/** One persistent microphone stream and a short recording for each spoken phrase. */
class MobileServerVoice {
    constructor() {
        this.stream = null;
        this.audioContext = null;
        this.analyser = null;
        this.request = null;
        this.capture = null;
        this.pending = null;
        this.queued = null;
        this.opening = null;
        this.generation = 0;
        this.previousAudioType = null;
        this.emptyClips = 0;
        this.emptyResults = 0;
    }

    async open() {
        if (this.stream && !this.stream.getAudioTracks().some(track => track.readyState === 'live' && !track.muted && track.enabled !== false)) {
            this.close();
        }
        if (this.stream) {
            if (this.audioContext?.state !== 'running') this.audioContext?.resume().catch(() => {});
            return;
        }
        if (this.opening) return this.opening;
        const generation = this.generation;
        this.opening = this.openMicrophone(generation);
        try { await this.opening; }
        catch (error) {
            if (generation === this.generation) this.close();
            throw error;
        }
        finally { this.opening = null; }
    }

    async openMicrophone(generation) {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            throw new Error('Registrazione non disponibile. Serve HTTPS e il permesso del microfono.');
        }
        try {
            if (navigator.audioSession && this.previousAudioType === null) {
                this.previousAudioType = navigator.audioSession.type;
                navigator.audioSession.type = 'play-and-record';
            }
        } catch (error) { /* API facoltativa sui browser. */ }
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
            try {
                this.audioContext = new AudioContext();
                this.audioContext.resume().catch(() => {});
            } catch (error) { this.audioContext = null; }
        }
        const stream = await navigator.mediaDevices.getUserMedia({audio: true});
        if (generation !== this.generation) {
            stream.getTracks().forEach(track => track.stop());
            throw new Error('Microfono chiuso.');
        }
        this.stream = stream;
        if (this.audioContext) {
            try {
                this.analyser = this.audioContext.createAnalyser();
                this.analyser.fftSize = 1024;
                this.source = this.audioContext.createMediaStreamSource(stream);
                this.source.connect(this.analyser);
                const silentOutput = this.audioContext.createGain();
                silentOutput.gain.value = 0;
                this.analyser.connect(silentOutput);
                silentOutput.connect(this.audioContext.destination);
            } catch (error) { this.analyser = null; }
        }
    }

    listen(request) {
        this.pause();
        this.emptyClips = 0;
        this.emptyResults = 0;
        this.request = request;
        this.audioContext?.resume().catch(() => {});
        this.startCapture();
    }

    notify(request, state, message) {
        if (this.request === request) request.onState?.(state, message);
    }

    startCapture() {
        const request = this.request;
        if (!request || this.capture || this.queued || document.hidden) return;
        if (!this.stream?.getAudioTracks().some(track => track.readyState === 'live')) {
            this.notify(request, 'blocked', 'Microfono interrotto. Riattiva il microfono.');
            return;
        }
        try {
            const recorder = window.pipelineRecorder(this.stream);
            const capture = {recorder, request, chunks: [], discard: false, voiced: false, lastVoice: 0,
                noise: 0.003, consecutive: 0, started: Date.now(), timer: null, closing: false};
            this.capture = capture;
            recorder.ondataavailable = event => {
                if (event.data.size) capture.chunks.push(event.data);
            };
            recorder.onstop = () => this.finishCapture(capture);
            recorder.onerror = () => {
                if (this.capture !== capture || this.request !== request) return;
                capture.discard = true;
                this.notify(request, 'blocked', 'Registrazione interrotta. Riattiva il microfono.');
                this.pause();
            };
            recorder.start();
            this.notify(request, 'listening', this.pending
                ? 'Sto trascrivendo. Puoi continuare a parlare o dire Successivo.'
                : 'Microfono attivo: parla, poi fai una breve pausa.');
            capture.timer = setInterval(() => this.checkVoice(capture), 100);
        } catch (error) {
            this.capture = null;
            this.notify(request, 'blocked', 'Impossibile registrare. Riattiva il microfono.');
        }
    }

    checkVoice(capture) {
        if (this.capture !== capture || capture.closing) return;
        const now = Date.now();
        const track = this.stream?.getAudioTracks()[0];
        if (!track || track.readyState !== 'live' || track.muted || track.enabled === false) {
            capture.mutedSince ??= now;
            if (now - capture.mutedSince >= 1500) {
                this.notify(capture.request, 'blocked', 'Audio interrotto. Riattiva il microfono per continuare.');
                this.close();
            }
            return;
        }
        capture.mutedSince = null;
        if (this.analyser && this.audioContext?.state === 'running') {
            if (!capture.samples) capture.samples = new Float32Array(this.analyser.fftSize);
            try { this.analyser.getFloatTimeDomainData(capture.samples); }
            catch { this.analyser = null; return; }
            const rms = Math.sqrt(capture.samples.reduce((sum, value) => sum + value * value, 0) / capture.samples.length);
            const threshold = Math.max(0.007, Math.min(0.035, capture.noise * 2.5));
            if (rms > threshold) {
                capture.consecutive++;
                capture.lastVoice = now;
                if (capture.consecutive >= 2 && !capture.voiced) {
                    capture.voiced = true;
                    this.notify(capture.request, 'listening', 'Voce rilevata: continua a parlare.');
                }
            } else {
                capture.consecutive = 0;
                if (!capture.voiced) capture.noise = 0.92 * capture.noise + 0.08 * rms;
            }
            if (capture.voiced && now - capture.lastVoice >= 1600) this.stopCapture(capture);
        } else if (!capture.manualHint) {
            capture.manualHint = true;
            this.notify(capture.request, 'listening', 'Microfono attivo. Tocca Trascrivi dopo aver parlato.');
        }
        // Audio analysers can remain silent on iOS even while MediaRecorder receives audio.
        // Periodically transcribe the captured audio even if voice detection did not trigger.
        if (now - capture.started >= 40000 || (!capture.voiced && now - capture.started >= 12000)) {
            this.stopCapture(capture);
        }
    }

    submit() {
        if (!this.capture || this.capture.closing) return false;
        this.stopCapture(this.capture);
        return true;
    }

    stopCapture(capture) {
        if (this.capture !== capture || capture.closing) return;
        capture.closing = true;
        clearInterval(capture.timer);
        capture.stopTimer = setTimeout(() => this.finishCapture(capture), 3000);
        try {
            if (capture.recorder.state !== 'inactive') capture.recorder.stop();
            else this.finishCapture(capture);
        } catch (error) {
            capture.discard = true;
            this.finishCapture(capture);
        }
    }

    async finishCapture(capture) {
        if (this.capture !== capture) return;
        clearTimeout(capture.stopTimer);
        clearInterval(capture.timer);
        this.capture = null;
        const request = capture.request;
        if (capture.discard || this.request !== request || !capture.chunks.length) {
            if (!capture.discard && this.request === request) {
                if (++this.emptyClips >= 3) {
                    this.notify(request, 'blocked', 'Il microfono non produce audio. Riattiva il microfono.');
                    this.close();
                } else this.notify(request, 'waiting', 'Nessun audio ricevuto. Riprovo.');
            }
            this.startCapture();
            return;
        }
        this.emptyClips = 0;
        if (this.pending) {
            this.queued = capture;
            this.notify(request, 'waiting', 'Sto completando la trascrizione. Attendi un momento.');
            return;
        }
        await this.uploadCapture(capture);
    }

    async uploadCapture(capture) {
        const request = capture.request;
        if (this.request !== request) return;

        const mime = (capture.recorder.mimeType || capture.chunks[0].type).split(';')[0];
        const audio = new Blob(capture.chunks, {type: mime});
        const form = new FormData();
        form.append('audio', audio, 'risposta.' + window.pipelineAudioFormat(mime));
        const controller = new AbortController();
        const pending = {controller, request};
        this.pending = pending;
        this.notify(request, 'waiting', 'Trascrizione della risposta in corso...');
        // Keep listening while the server transcribes, so a separate "Successivo" is not lost.
        this.startCapture();
        const timeout = setTimeout(() => controller.abort(), 90000);
        try {
            const response = await fetch('/trascrivi_risposta_locale', {method: 'POST', body: form, signal: controller.signal});
            if (response.redirected) throw new Error('Sessione scaduta. Accedi di nuovo.');
            const result = await response.json().catch(() => {
                throw new Error('Server non disponibile (HTTP ' + response.status + '). Riprova.');
            });
            if (this.request !== request) return;
            if (!response.ok || !result.success) throw new Error(result.error || 'Trascrizione non disponibile.');
            if (result.testo?.trim()) {
                this.emptyResults = 0;
                request.onText(result.testo.trim());
            } else if (++this.emptyResults >= 3) {
                this.notify(request, 'blocked', 'Nessuna parola riconosciuta. Tocca Riattiva mic o usa la tastiera.');
                this.close();
            } else this.notify(request, 'waiting', 'Nessuna parola riconosciuta. Riprovo.');
        } catch (error) {
            if (this.request === request) {
                this.notify(request, 'blocked', error.name === 'AbortError' ? 'Trascrizione scaduta. Riattiva il microfono.' : error.message);
                this.pause();
            }
        } finally {
            clearTimeout(timeout);
            if (this.pending === pending) this.pending = null;
            const queued = this.queued;
            this.queued = null;
            if (queued && this.request === queued.request) this.uploadCapture(queued);
            else this.startCapture();
        }
    }

    pause() {
        this.request = null;
        this.queued = null;
        if (this.capture) {
            this.capture.discard = true;
            this.stopCapture(this.capture);
        }
        this.pending?.controller.abort();
    }

    close() {
        this.generation++;
        this.pause();
        this.stream?.getTracks().forEach(track => track.stop());
        this.stream = null;
        this.analyser = null;
        this.source = null;
        this.audioContext?.close().catch(() => {});
        this.audioContext = null;
        if (this.previousAudioType !== null) {
            try { navigator.audioSession.type = this.previousAudioType; } catch (error) {}
            this.previousAudioType = null;
        }
    }
}
