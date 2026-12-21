const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sessionCode = fs.readFileSync(path.join(root, 'static/voice-session.js'), 'utf8');
const fieldsCode = fs.readFileSync(path.join(root, 'static/voice-fields.js'), 'utf8');
const serverVoiceCode = fs.readFileSync(path.join(root, 'static/mobile-server-voice.js'), 'utf8');

const platforms = {
    'Chrome iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/130.0 Mobile Safari/604.1',
    'Safari iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1',
    'Chrome Android': 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36',
    'Chrome Windows': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36'
};

function browser(userAgent, options = {}) {
    let time = 0;
    let nextTimer = 0;
    const timers = new Map();
    const elements = new Map();
    const listeners = new Map();
    let physical = null;
    let utterance = null;
    const recognitionAttempts = [];

    const setTimeout = (fn, delay) => {
        const id = ++nextTimer;
        timers.set(id, {fn, at: time + delay});
        return id;
    };
    const clearTimeout = id => timers.delete(id);
    function advance(ms) {
        const deadline = time + ms;
        while (true) {
            const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
            if (!next || next[1].at > deadline) break;
            timers.delete(next[0]);
            time = next[1].at;
            next[1].fn();
        }
        time = deadline;
    }
    function element(id) {
        if (!elements.has(id)) elements.set(id, {
            value: '', textContent: '', style: {}, tagName: 'INPUT', checked: false,
            children: [], addEventListener() {}, scrollIntoView() {},
            replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); },
            get childElementCount() { return this.children.length; }
        });
        return elements.get(id);
    }
    class Recognition {
        start() {
            if (physical) throw Error('Concurrent microphone sessions');
            if (utterance) throw Error('Recognition started while assistant was speaking');
            physical = this;
            recognitionAttempts.push(this);
            if (!options.hangOnStart) setTimeout(() => { if (physical === this) this.onstart?.(); }, 20);
        }
        abort() {
            if (physical !== this) return;
            setTimeout(() => {
                if (physical === this) physical = null;
                if (!options.omitEndOnAbort) this.onend?.();
            }, 180);
        }
    }
    const window = {
        isSecureContext: true,
        webkitSpeechRecognition: Recognition,
        addEventListener() {},
        speechSynthesis: {
            getVoices: () => [],
            speak(value) {
                assert.equal(physical, null, 'assistant begins speaking only after microphone is released');
                utterance = value;
                setTimeout(() => {
                    if (utterance !== value) return;
                    utterance = null;
                    if (!options.omitSpeechEnd) value.onend?.();
                }, 300);
            },
            cancel() {
                const old = utterance;
                utterance = null;
                old?.onerror?.();
            }
        }
    };
    const document = {
        hidden: false,
        getElementById: element,
        createElement: () => ({textContent: ''}),
        querySelector: value => element(value.match(/name="([^"]+)"/)[1]),
        addEventListener: (event, fn) => listeners.set(event, fn)
    };
    const context = vm.createContext({window, document, navigator: {userAgent, platform: 'iPhone'},
        SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } }, setTimeout, clearTimeout, console, alert() {}});
    vm.runInContext(sessionCode + '\n' + fieldsCode + '\n' + serverVoiceCode, context);
    return {
        context, element, advance, window, document, recognitionAttempts,
        get active() { return physical; },
        run(code) { return vm.runInContext(code, context); },
        say(text, final = true) {
            assert.ok(physical, 'microphone is listening');
            const rec = physical;
            const result = [{transcript: text}];
            result.isFinal = final;
            rec.onresult({resultIndex: 0, results: [result]});
        },
        disconnect() {
            assert.ok(physical);
            const rec = physical;
            physical = null;
            rec.onend?.();
        },
        fail(error) { assert.ok(physical); physical.onerror?.({error}); },
        hide() { document.hidden = true; listeners.get('visibilitychange')?.(); },
        show() { document.hidden = false; listeners.get('visibilitychange')?.(); }
    };
}

const questions = [
    'codiceCliente', 'nomeProspect', 'SitoWeb', 'Indirizzo_Prospect', 'Referente', 'Telefono',
    'Sales', 'Confidenza', 'Servizio', 'Canone', 'data_fine', 'Note'
].map(campo => ({campo, domanda: 'Domanda ' + campo}));
const answers = ['DEMO001', 'Azienda di prova', 'www esempio it', 'Via Demo 4 Milano', 'Mario Rossi',
    '3481234567', 'Lucia Bianchi', 'cinquanta percento', 'Cyber', '100 euro 200 euro 300 euro', '20 gennaio 2027', 'Nota di test'];

function loadDashboard(b) {
    const html = fs.readFileSync(path.join(root, 'dashboard.html'), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
        .replace(/\{\{ domande_vocale \| default\(\[\]\) \| tojson \| safe \}\}/, JSON.stringify(questions));
    b.run(script);
}

for (const [platform, userAgent] of Object.entries(platforms)) {
    test(`${platform}: 12 domande, 3 distacchi e risposte preservate`, () => {
        const b = browser(userAgent);
        loadDashboard(b);
        b.run('avviaIntervistaLive()');
        b.advance(650);
        for (let index = 0; index < answers.length; index++) {
            if ([2, 5, 9].includes(index)) {
                b.disconnect(); // disconnessione senza risultato finale
                b.advance(700);
            }
            b.say(answers[index], false);
            b.say(answers[index] + (index === answers.length - 1 ? ' termina' : ' successivo'));
            b.advance(1100);
        }
        assert.equal(b.element('nomeProspect').value, 'Azienda di prova');
        assert.equal(b.element('SitoWeb').value, 'wwwesempioit');
        assert.equal(b.element('Confidenza').value, '50');
        assert.equal(b.element('Canone').value, '100');
        assert.equal(b.element('CanoneTotale').value, '200');
        assert.equal(b.element('ValoreVenditaUT').value, '300');
        assert.equal(b.element('data_fine').value, '2027-01-20');
        assert.equal(b.element('Note').value, 'Nota di test');
        assert.equal(b.active, null);
        assert.equal(b.element('liveInterviewBox').style.display, 'none');
    });
}

test('ripartenza dopo no-speech, network e risultati parziali', () => {
    const b = browser(platforms['Chrome iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    b.fail('no-speech'); b.advance(1100);
    b.fail('network'); b.advance(1100);
    b.say('DEMO001', false);
    b.disconnect(); b.advance(700);
    b.say('successivo'); b.advance(1100);
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
    assert.match(b.element('testoDomandaCorrente').textContent, /nomeProspect/);
});

test('eventi obsoleti non scrivono nella domanda successiva', () => {
    const b = browser(platforms['Safari iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    const old = b.active;
    b.say('DEMO001 successivo'); b.advance(1100);
    const result = [{transcript: 'ritardo'}]; result.isFinal = true;
    old.onresult({results: [result]});
    assert.equal(b.element('nomeProspect').value, '');
    b.say('Azienda nuova');
    assert.equal(b.element('nomeProspect').value, 'Azienda nuova');
});

test('permesso negato e riattivazione manuale', () => {
    const b = browser(platforms['Chrome iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    b.fail('not-allowed'); b.advance(5000);
    assert.equal(b.active, null);
    assert.match(b.element('liveStatus').textContent, /not-allowed/);
    b.run('riattivaAscoltoLive()'); b.advance(100);
    b.say('DEMO001');
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
});

test('timeout start e assenza di end non bloccano le domande', () => {
    const b = browser(platforms['Chrome Android'], {hangOnStart: true, omitEndOnAbort: true});
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(15000);
    assert.ok(b.recognitionAttempts.length >= 2);
    b.run('prossimaDomandaLive()'); b.advance(2500);
    assert.match(b.element('testoDomandaCorrente').textContent, /nomeProspect/);
    assert.ok(b.active);
});

test('lettura senza evento end: il timer riattiva il microfono', () => {
    const b = browser(platforms['Chrome iPhone'], {omitSpeechEnd: true});
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(15000);
    b.say('DEMO001');
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
});

test('background, ripresa manuale e annullamento', () => {
    const b = browser(platforms['Safari iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    b.say('DEMO001');
    b.hide(); b.advance(1000);
    assert.equal(b.active, null);
    b.show(); b.run('riattivaAscoltoLive()'); b.advance(100);
    b.run('annullaIntervistaLive()'); b.advance(650);
    assert.equal(b.active, null);
    assert.equal(b.element('codiceCliente').value, '');
});

test('intervista mobile: ripartenza alla terza domanda e riepilogo', () => {
    const b = browser(platforms['Chrome iPhone']);
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    b.run(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
    b.run('iniziaIntervista()'); b.advance(650);
    b.say('DEMO001 successivo'); b.advance(1000);
    b.say('Azienda Mobile successivo'); b.advance(1000);
    b.disconnect(); b.advance(700);
    b.say('www esempio it successivo'); b.advance(1000);
    b.say('Via Roma termina'); b.advance(1000);
    assert.equal(b.run('risposteRaccolte.codiceCliente'), 'DEMO001');
    assert.equal(b.run('risposteRaccolte.nomeProspect'), 'Azienda Mobile');
    assert.equal(b.run('risposteRaccolte.SitoWeb'), 'www esempio it');
    assert.equal(b.run('risposteRaccolte.Indirizzo_Prospect'), 'Via Roma');
    assert.equal(b.run('faseCorrente'), 'ASK_FILENAME');
    b.run('confermaNomeFile()'); b.advance(650);
    assert.equal(b.run('faseCorrente'), 'POST_AUDIO');
    assert.equal(b.active, null);
});

for (const platform of ['Chrome iPhone', 'Safari iPhone', 'Chrome Android']) {
    test(`${platform}: intervista mobile completa con 14 domande e più riavvii`, () => {
        const b = browser(platforms[platform]);
        const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
        b.run(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
        const values = ['DEMO001', 'Azienda intera', 'www esempio it', 'Via Test 1', 'Mario Rossi',
            'Responsabile IT', '3481234567', 'Lucia Bianchi', 'Paolo Verdi', 'cinquanta percento',
            'Cyber', '100 euro 200 euro 300 euro', '20 gennaio 2027', 'Note finali'];
        b.run('iniziaIntervista()'); b.advance(650);
        for (let index = 0; index < values.length; index++) {
            if ([2, 6, 10].includes(index)) {
                b.fail(index === 6 ? 'audio-capture' : 'no-speech');
                b.advance(900);
            }
            b.say(values[index], false);
            b.say(values[index]);
            // Il browser mobile chiude normalmente la sessione dopo la frase.
            b.disconnect(); b.advance(700);
            b.say(index === values.length - 1 ? 'termina' : 'successivo');
            b.advance(1100);
        }
        const payload = JSON.parse(b.run('JSON.stringify(costruisciPayloadStrutturato(risposteRaccolte))'));
        assert.equal(payload.nomeProspect, 'Azienda intera');
        assert.equal(payload.Confidenza, '50');
        assert.equal(payload.CanoneTotale, '200');
        assert.equal(payload.data_fine, '2027-01-20');
        assert.equal(payload.Note, 'Note finali');
        assert.equal(b.run('faseCorrente'), 'ASK_FILENAME');
        b.run('confermaNomeFile()'); b.advance(650);
        assert.equal(b.active, null);
    });
}

test('Chrome iPhone: una frase finalizzata e comando successivo in due sessioni', () => {
    const b = browser(platforms['Chrome iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    b.say('DEMO001'); b.disconnect(); b.advance(650);
    b.say('successivo'); b.advance(1100);
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
    assert.match(b.element('testoDomandaCorrente').textContent, /nomeProspect/);
    assert.equal(b.recognitionAttempts.every(recognition => recognition.continuous === false), true);
});

test('varie interruzioni audio consecutive terminano con stato leggibile e ripresa manuale', () => {
    const b = browser(platforms['Chrome iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    for (let index = 0; index < 5; index++) {
        b.fail('audio-capture'); b.advance(1800);
    }
    assert.equal(b.active, null);
    assert.match(b.element('liveStatus').textContent, /audio-capture/);
    assert.match(b.element('liveStatus').textContent, /Ascolta/);
    b.run('riattivaAscoltoLive()'); b.advance(100);
    b.say('DEMO001');
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
});

test('Chrome iPhone: avanzamento rapido e tap Ascolta durante lettura', () => {
    const b = browser(platforms['Chrome iPhone']);
    loadDashboard(b);
    b.run('avviaIntervistaLive()'); b.advance(650);
    b.say('DEMO001 successivo');
    b.run('prossimaDomandaLive()');
    b.advance(800);
    b.run('riattivaAscoltoLive()'); b.advance(1200);
    b.say('www esempio it');
    assert.equal(b.element('codiceCliente').value, 'DEMO001');
    assert.equal(b.element('nomeProspect').value, '');
    assert.equal(b.element('SitoWeb').value, 'wwwesempioit');
});

for (const live of [true, false]) {
    test((live ? 'Live' : 'Mobile') + ': Successivo provvisorio seguito da fine ascolto', () => {
        const b = browser(platforms['Chrome iPhone']);
        if (live) loadDashboard(b);
        else b.run(fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]);
        b.run(live ? 'avviaIntervistaLive()' : 'iniziaIntervista()');
        b.advance(650);
        b.say('Mario, successivo', false);
        b.disconnect();
        b.advance(1100);
        assert.equal(b.run(live ? 'indiceDomanda' : 'indice'), 1);
        assert.equal(b.run(live ? 'liveAnswers.codiceCliente' : 'risposteRaccolte.codiceCliente'), 'Mario');
        b.say('successivo', false);
        b.say('azienda', true);
        b.disconnect();
        b.advance(1100);
        assert.equal(b.run(live ? 'indiceDomanda' : 'indice'), 1);
    });
}
