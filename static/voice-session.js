function pipelineCommand(str) {
    const testo = (str || '').trim();
    const match = testo.match(/(?:^|\s|[,.!?])((?:vai alla |passa alla )?(?:domanda )?(?:successiv[oa]|prossim[oa])(?: domanda)?|(?:vai )?avanti|salta|(?:domanda )?precedente|indietro|termina(?: intervista)?|fine intervista)[.!?,\s]*$/i);
    if (!match) return {testo: testo.replace(/[.,!?]+$/g, ''), comando: null};
    const parola = match[1].toLowerCase();
    const comando = /precedente|indietro/.test(parola) ? 'PREV' : /termina|fine intervista/.test(parola) ? 'END' : 'NEXT';
    return {testo: testo.slice(0, match.index).trim().replace(/[.,!?]+$/g, ''), comando};
}

class PipelineSpeechSession {
    constructor() {
        this.request = null;
        this.active = null;
        this.retryTimer = null;
        this.idleTimer = null;
        this.idleCallback = null;
        this.failures = 0;
    }

    listen(callbacks, delay = 0) {
        clearTimeout(this.retryTimer);
        clearTimeout(this.idleTimer);
        this.idleCallback = null;
        this.request = callbacks;
        this.failures = 0;
        if (this.active) {
            this.notify(callbacks, 'waiting', 'Riattivazione del microfono...');
            this.abortAttempt(this.active);
        } else if (delay) {
            this.notify(callbacks, 'waiting', 'Attivazione del microfono...');
            this.retryTimer = setTimeout(() => this.startAttempt(), delay);
        } else {
            this.startAttempt();
        }
    }

    pause(onIdle = null) {
        clearTimeout(this.retryTimer);
        clearTimeout(this.idleTimer);
        this.request = null;
        this.idleCallback = onIdle;
        if (this.active) this.abortAttempt(this.active);
        else this.notifyIdle();
    }

    notifyIdle() {
        const callback = this.idleCallback;
        this.idleCallback = null;
        if (callback) callback();
    }

    notify(request, state, message) {
        request?.onState?.(state, message);
    }

    startAttempt() {
        const request = this.request;
        if (!request || this.active || document.hidden) return;
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!window.isSecureContext || !Recognition) {
            this.request = null;
            this.notify(request, 'blocked', 'Riconoscimento web non disponibile. Usa il microfono della tastiera.');
            return;
        }

        let recognition;
        try { recognition = new Recognition(); }
        catch (error) {
            this.retry(request, 'Impossibile inizializzare il riconoscimento');
            return;
        }
        const attempt = {recognition, request, watchdog: null, closing: false};
        this.active = attempt;
        recognition.lang = 'it-IT';
        // Una frase per sessione evita i blocchi della modalità continua sui telefoni.
        recognition.continuous = !(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
        recognition.interimResults = true;

        const current = () => this.active === attempt && this.request === request && !attempt.closing;
        request.onAttempt?.();
        this.notify(request, 'waiting', 'Attivazione del microfono...');
        recognition.onstart = () => {
            if (!current()) return;
            this.notify(request, 'listening', 'Servizio vocale attivo: parla ora.');
            this.watch(attempt, 12000);
        };
        recognition.onaudiostart = () => {
            if (!current()) return;
            this.notify(request, 'listening', 'Microfono attivo: parla ora.');
            this.watch(attempt, 12000);
        };
        recognition.onspeechstart = () => {
            if (!current()) return;
            this.notify(request, 'listening', 'Voce rilevata: attendo la trascrizione.');
            this.watch(attempt, 15000);
        };
        recognition.onaudioend = () => {
            if (!current()) return;
            attempt.audioEnded = true;
            this.notify(request, 'waiting', 'Audio terminato. Attendo il risultato...');
            this.watch(attempt, 2500);
        };
        recognition.onresult = event => {
            if (!current()) return;
            this.failures = 0;
            this.watch(attempt, attempt.audioEnded ? 2500 : 15000);
            // Some mobile sessions end with only an interim navigation command.
            const results = Array.from(event.results);
            const last = results[results.length - 1];
            const command = last && !last.isFinal && pipelineCommand(last[0].transcript).comando;
            attempt.navigation = null;
            if (command === 'NEXT' || command === 'PREV') {
                const snapshot = results.map(result => Object.assign([{transcript: result[0].transcript}], {isFinal: true}));
                attempt.navigation = {resultIndex: event.resultIndex, results: snapshot};
            }
            request.onResult(event);
        };
        recognition.onerror = event => {
            if (!current()) return;
            const error = event.error || 'unknown';
            attempt.error = error;
            if (['not-allowed', 'service-not-allowed', 'language-not-supported'].includes(error)) {
                this.request = null;
                this.notify(request, 'blocked', 'Microfono: ' + error + '. Tocca Ascolta per riprovare o usa la tastiera.');
            } else {
                this.notify(request, 'waiting', 'Ascolto interrotto (' + error + '). Riattivazione...');
            }
            this.abortAttempt(attempt);
        };
        recognition.onend = () => {
            const navigation = current() && attempt.navigation;
            this.release(attempt);
            if (navigation && this.request === request && !document.hidden) request.onResult(navigation);
        };

        this.watch(attempt, 6500);
        try { recognition.start(); }
        catch (error) {
            attempt.error = error.name || 'start';
            this.release(attempt);
        }
    }

    watch(attempt, milliseconds) {
        clearTimeout(attempt.watchdog);
        attempt.watchdog = setTimeout(() => {
            attempt.error = 'timeout';
            this.abortAttempt(attempt);
        }, milliseconds);
    }

    abortAttempt(attempt) {
        if (this.active !== attempt || attempt.closing) return;
        attempt.closing = true;
        clearTimeout(attempt.watchdog);
        // Attendi l'evento end, anche se il browser ha già emesso error.
        attempt.watchdog = setTimeout(() => this.release(attempt), 1800);
        try { attempt.recognition.abort(); }
        catch (error) { this.release(attempt); }
    }

    release(attempt) {
        if (this.active !== attempt) return;
        clearTimeout(attempt.watchdog);
        this.active = null;
        if (this.idleCallback) {
            // Lascia al sistema audio il tempo di rilasciare il microfono prima della sintesi.
            this.idleTimer = setTimeout(() => this.notifyIdle(), 150);
        } else if (this.request === attempt.request) {
            this.retry(this.request, 'Riattivazione automatica del microfono' + (attempt.error ? ' (' + attempt.error + ')' : ''));
        } else if (this.request) {
            this.retryTimer = setTimeout(() => this.startAttempt(), 300);
        }
    }

    retry(request, reason) {
        if (!request || this.request !== request || document.hidden) return;
        if (++this.failures > 4) {
            this.request = null;
            this.notify(request, 'blocked', reason + ' non riuscita. Tocca Ascolta per riprovare o usa la dettatura della tastiera.');
            return;
        }
        this.notify(request, 'waiting', reason + '...');
        this.retryTimer = setTimeout(() => this.startAttempt(), Math.min(350 * this.failures, 1400));
    }
}
