const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const scripts = ['static/voice-fields.js', 'static/voice-session.js', 'static/mobile-server-voice.js']
    .map(name => fs.readFileSync(path.join(root, name), 'utf8'));
scripts.push(fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]);

function simulation(options = {}) {
    let time = 0;
    let timerId = 0;
    let amplitude = 0;
    let captures = 0;
    let streamCount = 0;
    let stoppedTracks = 0;
    let browserSpeechStarts = 0;
    const timers = new Map();
    const elements = new Map();
    const responses = [];
    const requests = [];
    const listeners = new Map();
    const setTimeout = (fn, delay) => {
        const id = ++timerId;
        timers.set(id, {fn, at: time + (delay || 0)});
        return id;
    };
    const clearTimeout = id => timers.delete(id);
    const setInterval = (fn, delay) => {
        const id = ++timerId;
        timers.set(id, {fn, at: time + delay, repeat: delay});
        return id;
    };
    async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }
    async function advance(ms) {
        await flush();
        const deadline = time + ms;
        for (;;) {
            const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
            if (!next || next[1].at > deadline) break;
            const [id, timer] = next;
            time = timer.at;
            if (timer.repeat) timer.at += timer.repeat;
            else timers.delete(id);
            timer.fn();
            await flush();
        }
        time = deadline;
        await flush();
    }
    function element(id) {
        if (!elements.has(id)) elements.set(id, {
            value: id === 'voiceMode' ? 'server' : '', textContent: '', checked: false, style: {},
            children: [], scrollIntoView() {}, addEventListener() {}, replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); },
            get childElementCount() { return this.children.length; }
        });
        return elements.get(id);
    }
    class Recorder {
        constructor() { this.mimeType = options.mime || 'audio/mp4'; this.state = 'inactive'; }
        start() { assert.equal(this.state, 'inactive'); this.state = 'recording'; captures++; }
        stop() {
            assert.equal(this.state, 'recording');
            this.state = 'inactive';
            setTimeout(() => {
                if (!options.emptyAudio) this.ondataavailable?.({data: new Blob(['voice'], {type: this.mimeType})});
                this.onstop?.();
            }, 10);
        }
    }
    class AudioContext {
        constructor() { this.state = 'running'; }
        async resume() { this.state = 'running'; }
        async close() { this.state = 'closed'; }
        createAnalyser() { return {fftSize: 1024, connect() {}, getFloatTimeDomainData(array) { array.fill(amplitude); }}; }
        createGain() { return {gain: {value: 1}, connect() {}}; }
        createMediaStreamSource() { return {connect() {}}; }
    }
    let speaking = null;
    const window = {
        isSecureContext: true,
        ...(options.noAnalyser ? {} : {AudioContext}),
        addEventListener() {},
        webkitSpeechRecognition: class { start() { browserSpeechStarts++; throw Error('Browser recognition must not start in server mode'); } },
        pipelineRecorder: () => new Recorder(),
        pipelineAudioFormat: mime => mime.includes('mp4') ? 'm4a' : 'webm',
        speechSynthesis: {
            getVoices: () => [],
            speak(utterance) {
                speaking = utterance;
                setTimeout(() => { if (speaking === utterance) { speaking = null; utterance.onend?.(); } }, 250);
            },
            cancel() { const old = speaking; speaking = null; old?.onerror?.(); }
        }
    };
    const document = {
        querySelector: value => element(value.match(/name="([^"]+)"/)[1]),
        hidden: false, getElementById: element, createElement: () => ({textContent: ''}),
        addEventListener: (event, handler) => listeners.set(event, handler)
    };
    const navigator = {userAgent: options.userAgent || 'iPhone CriOS', audioSession: {type: 'auto'}, mediaDevices: {
        async getUserMedia() {
            if (options.permissionDenied) throw Error('Permesso negato');
            streamCount++;
            const track = {readyState: 'live', stop() { if (this.readyState === 'live') stoppedTracks++; this.readyState = 'ended'; }};
            return {getTracks: () => [track], getAudioTracks: () => [track]};
        }
    }};
    const fetch = (url, request) => {
        assert.equal(url, '/trascrivi_risposta_locale');
        requests.push({url, audio: request.body.get('audio')});
        const response = responses.shift() || {testo: ''};
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => resolve({ok: !response.error, json: async () => ({success: !response.error, ...response})}), response.delay || 300);
            request.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }, {once: true});
        });
    };
    const context = vm.createContext({window, document, location: {reload() {}}, navigator, fetch, Blob, FormData, AbortController, DOMException,
        MediaRecorder: Recorder, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
        setTimeout, clearTimeout, setInterval, clearInterval: clearTimeout, Date: class extends Date { static now() { return time; } }, console});
    const page = options.live ? fs.readFileSync(path.join(root, 'dashboard.html'), 'utf8')
        .match(/<script>([\s\S]*?)<\/script>/)[1]
        .replace(/\{\{ domande_vocale .*?\}\}/, JSON.stringify(['codiceCliente','nomeProspect','SitoWeb','Note']
            .map(campo => ({campo, domanda: campo})))) : scripts.at(-1);
    vm.runInContext([...scripts.slice(0, -1), page].join('\n'), context);
    const run = script => vm.runInContext(script, context);
    return {
        run, advance, element, navigator, requests,
        get streamCount() { return streamCount; }, get stoppedTracks() { return stoppedTracks; },
        get speaking() { return speaking; }, get captures() { return captures; }, get browserSpeechStarts() { return browserSpeechStarts; },
        allowMicrophone() { options.permissionDenied = false; },
        queue(response) { responses.push(typeof response === 'string' ? {testo: response} : response); },
        async say(response) {
            responses.push(typeof response === 'string' ? {testo: response} : response);
            amplitude = 0.035;
            await advance(650);
            amplitude = 0;
            await advance(2650);
        },
        async hide() { document.hidden = true; listeners.get('visibilitychange')?.(); await advance(10); },
        show() { document.hidden = false; listeners.get('visibilitychange')?.(); }
    };
}

const phrases = ['DEMO001', 'Azienda intera', 'www esempio it', 'Via Test 1', 'Mario Rossi',
    'Responsabile IT', '3481234567', 'Lucia Bianchi', 'Paolo Verdi', 'cinquanta percento',
    'Cyber', '100 euro 200 euro 300 euro', '20 gennaio 2027', 'Note finali'];

for (const [platform, userAgent, mime] of [
    ['Chrome iPhone', 'iPhone CriOS', 'audio/mp4'],
    ['Safari iPhone', 'iPhone Safari', 'audio/mp4'],
    ['Chrome Android', 'Android Chrome', 'audio/webm']
]) {
    test(`${platform}: 14 domande, tutti i comandi vocali e un solo microfono`, async () => {
        const sim = simulation({userAgent, mime});
        await sim.run('iniziaIntervista()');
        await sim.advance(600);
        for (let index = 0; index < phrases.length; index++) {
            assert.equal(sim.run('indice'), index);
            await sim.say(phrases[index] + (index === 13 ? ', termina' : ', successivo'));
        }
        assert.equal(sim.run('faseCorrente'), 'ASK_FILENAME');
        await sim.say('conferma');
        assert.equal(sim.run('faseCorrente'), 'POST_AUDIO');
        assert.equal(sim.run('risposteRaccolte.nomeProspect'), 'Azienda intera');
        assert.equal(sim.run('risposteRaccolte.Note'), 'Note finali');
        assert.equal(sim.streamCount, 1);
        assert.equal(sim.stoppedTracks, 1);
        assert.equal(sim.browserSpeechStarts, 0);
        assert.equal(sim.requests.length, 15);
        assert.equal(sim.requests[0].audio.type, mime);
        assert.equal(sim.navigator.audioSession.type, 'auto');
    });
}

test('risposta e Successivo separati: nessuna perdita del testo', async () => {
    const sim = simulation();
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    await sim.say('DEMO001');
    assert.equal(sim.run('indice'), 0);
    await sim.say('vai alla domanda successiva');
    assert.equal(sim.run('risposteRaccolte.codiceCliente'), 'DEMO001');
    assert.equal(sim.run('indice'), 1);
    await sim.say('Azienda chiamata avanti nel futuro');
    assert.equal(sim.run('indice'), 1);
    await sim.say('successivo');
    assert.equal(sim.run('risposteRaccolte.nomeProspect'), 'Azienda chiamata avanti nel futuro');
    assert.equal(sim.run('indice'), 2);
});

test('assenza di WebAudio: trascrizione manuale resta disponibile', async () => {
    const sim = simulation({noAnalyser: true});
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    sim.queue('DEMO001 successivo'); sim.run('trascriviLocaleOra()'); await sim.advance(1000);
    assert.equal(sim.run('indice'), 1);
    assert.equal(sim.run('risposteRaccolte.codiceCliente'), 'DEMO001');
});

test('errore del server e ripresa senza riavviare l’intervista', async () => {
    const sim = simulation();
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    await sim.say({error: 'Motore occupato'});
    assert.match(sim.element('micHwBarText').textContent, /Motore occupato/);
    assert.equal(sim.run('indice'), 0);
    await sim.run('riattivaMicManuale()'); await sim.advance(200);
    await sim.say('DEMO001 successivo');
    assert.equal(sim.run('indice'), 1);
    assert.equal(sim.streamCount, 1);
});

test('permesso negato e permesso concesso al secondo tentativo', async () => {
    const sim = simulation({permissionDenied: true});
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    assert.equal(sim.streamCount, 0);
    sim.allowMicrophone();
    await sim.run('riattivaMicManuale()'); await sim.advance(200);
    await sim.say('DEMO001 successivo');
    assert.equal(sim.run('indice'), 1);
});

test('interruzione in background chiude il microfono e riprende dalla domanda corrente', async () => {
    const sim = simulation();
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    await sim.say('DEMO001 successivo');
    await sim.hide();
    assert.equal(sim.stoppedTracks, 1);
    sim.show(); await sim.run('riattivaMicManuale()'); await sim.advance(100);
    await sim.say('Azienda ripresa successivo');
    assert.equal(sim.run('risposteRaccolte.nomeProspect'), 'Azienda ripresa');
    assert.equal(sim.streamCount, 2);
});

test('analizzatore iPhone silenzioso: anche senza rilevare la voce trascrive il clip e avanza', async () => {
    const sim = simulation();
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    // The analyser remains at zero, even though MediaRecorder delivers actual audio.
    sim.queue('DEMO001 successivo');
    await sim.advance(13000);
    assert.equal(sim.run('indice'), 1);
    assert.equal(sim.run('risposteRaccolte.codiceCliente'), 'DEMO001');
});

test('Successivo pronunciato mentre il server trascrive la risposta precedente', async () => {
    const sim = simulation();
    await sim.run('iniziaIntervista()'); await sim.advance(600);
    await sim.say({testo: 'DEMO001', delay: 5000});
    assert.equal(sim.run('indice'), 0);
    await sim.say('successivo');
    await sim.advance(2500);
    assert.equal(sim.run('indice'), 1);
    assert.equal(sim.run('risposteRaccolte.codiceCliente'), 'DEMO001');
    assert.equal(sim.requests.length, 2);
});

test('importi pronunciati in lettere dal motore italiano vengono convertiti', () => {
    const sim = simulation();
    assert.deepEqual(JSON.parse(sim.run('JSON.stringify(estraiTreImporti("cento euro duecento euro millecinquecento euro"))')), ['100', '200', '1500']);
    assert.deepEqual(JSON.parse(sim.run('JSON.stringify(estraiTreImporti("zero euro duecento euro tremila euro"))')), ['0', '200', '3000']);
});

for (const live of [true, false]) {
    test((live ? 'Live' : 'Mobile') + ': server, microfono muto e comando separato', async () => {
        const sim = simulation({live});
        sim.element('liveVoiceMode').value = 'server';
        await sim.run(live ? 'avviaIntervistaLive()' : 'iniziaIntervista()');
        await sim.advance(600);
        await sim.say('uno successivo');
        await sim.say('azienda demo');
        await sim.say('vai alla domanda successiva');
        const index = live ? 'indiceDomanda' : 'indice';
        assert.equal(sim.run(index), 2);
        sim.run((live ? 'liveServer' : 'serverVoice') + '.stream.getAudioTracks()[0].muted = true');
        await sim.advance(2000);
        assert.equal(sim.stoppedTracks, 1);
        await sim.run(live ? 'riattivaAscoltoLive()' : 'riattivaMicManuale()');
        await sim.advance(500);
        await sim.say('esempio punto it avanti');
        assert.equal(sim.run(index), 3);
        assert.equal(sim.run(live ? 'liveAnswers.nomeProspect' : 'risposteRaccolte.nomeProspect'), 'azienda demo');
        assert.equal(sim.browserSpeechStarts, 0);
        sim.run(live ? 'annullaIntervistaLive()' : 'annullaIntervista()');
        assert.equal(sim.stoppedTracks, 2);
    });
}

for (const live of [true, false]) {
    test((live ? 'Live' : 'Mobile') + ': prima domanda al tocco, microfono solo dopo la lettura', async () => {
        const sim = simulation({live});
        sim.element('liveVoiceMode').value = 'server';
        sim.run(live ? 'avviaIntervistaLive()' : 'iniziaIntervista()');
        assert.ok(sim.speaking?.text);
        await sim.advance(200);
        assert.equal(sim.streamCount, 0);
        await sim.advance(400);
        assert.equal(sim.streamCount, 1);
        assert.equal(sim.captures, 1);
    });
}
