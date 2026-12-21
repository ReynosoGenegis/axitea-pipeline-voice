# Pipeline Voice — demo su Render

La modalità demo usa SQLite e credenziali dimostrative. Le chiamate SQL aziendali sono escluse quando `DEMO_MODE=1`. L'interfaccia, le funzionalità vocali, il salvataggio delle opportunità e la PWA sono utilizzabili con dati di prova.

## Deploy gratuito

1. Crea un repository GitHub privato con i file di questa applicazione nella radice del repository. Usa una copia pulita, senza la cronologia del repository originale e senza il file `.env`.
2. Nel dashboard Render, scegli **New → Blueprint** e collega il repository. Il file `render.yaml` prepara un Web Service Python gratuito.
3. Quando Render richiede `DEMO_PASSWORD`, scegli una password per il test. L'utente è `demo`. La chiave Flask viene generata da Render.
4. Conferma la creazione del servizio e attendi il deploy. Render fornisce un indirizzo `https://...onrender.com`.

In alternativa, con **New → Web Service**, scegli il piano Free e configura:

- Build command: `pip install -r requirements.txt && python setup_voice_model.py`
- Start command: `gunicorn --workers 1 --threads 4 --timeout 120 --bind 0.0.0.0:$PORT app:app`
- Variabili: `DEMO_MODE=1`, `DEMO_USERNAME=demo`, `DEMO_PASSWORD` (una password scelta da te), `APP_SECRET_KEY` (una stringa casuale lunga).

La modalità demo usa un database SQLite locale. I dati e gli allegati possono andare persi quando l'istanza gratuita viene riavviata o sospesa. Usa solo dati inventati.

## Prova su iPhone o Android

Apri l'indirizzo HTTPS, accedi come `demo` e seleziona **Intervista Mobile**. Usa la modalità **Compatibile iPhone / Android (server)**, disponibile quando il modello italiano Vosk è installato. L'app registra brevi frasi e le trascrive sul server, senza Gemini. Puoi rispondere e pronunciare «Successivo» nella stessa frase o separatamente. Se il rilevamento della pausa non funziona, premi **Trascrivi ora**. La modalità **Riconoscimento del browser** rimane disponibile.

Se hai già creato un Web Service manualmente su Render, aggiorna il **Build Command** nelle impostazioni con il comando precedente, poi esegui **Manual Deploy → Deploy latest commit**. Il modello italiano viene scaricato durante la build e non serve una API Key per la trascrizione locale. La prima trascrizione può essere più lenta perché carica il modello in memoria.

Da Safari usa **Condividi → Aggiungi alla schermata Home** per installare la PWA. Da Chrome su Android usa **Installa app** o **Aggiungi alla schermata Home**.

## Gemini facoltativo

Per provare la trascrizione AI aggiungi `GEMINI_API_KEY` alle variabili Render. Puoi scegliere il modello con `GEMINI_MODEL`. Senza la chiave, la demo rimane utilizzabile con riconoscimento web, dettatura e inserimento manuale. L'audio elaborato tramite Gemini viene inviato a Google.

## Modalità aziendale locale

Esegui `python -m pip install -r requirements.txt`, quindi configura `.env` usando `.env.example`. Imposta `DEMO_MODE=0`, le variabili SQL e la chiave Flask. Su Windows serve il driver Microsoft ODBC configurato in `ODBC_DRIVER`. Infine avvia con `python app.py`.

Per installare il motore vocale locale esegui anche `python setup_voice_model.py`. I test dei flussi vocali si eseguono con `node --test tests/voice-session.test.cjs tests/mobile-server-voice.test.cjs`.

Il file `.env` è escluso da Git. Non caricare credenziali, certificati privati, database o allegati sul repository.
