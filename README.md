# Pipeline Voice — demo su Render

La modalità demo usa SQLite e credenziali dimostrative. Le chiamate SQL aziendali sono escluse quando `DEMO_MODE=1`. L'interfaccia, le funzionalità vocali, il salvataggio delle opportunità e la PWA sono utilizzabili con dati di prova.

## Deploy gratuito

1. Crea un repository GitHub privato con i file di questa applicazione nella radice del repository. Usa una copia pulita, senza la cronologia del repository originale e senza il file `.env`.
2. Nel dashboard Render, scegli **New → Blueprint** e collega il repository. Il file `render.yaml` prepara un Web Service Python gratuito.
3. Quando Render richiede `DEMO_PASSWORD`, scegli una password per il test. L'utente è `demo`. La chiave Flask viene generata da Render.
4. Conferma la creazione del servizio e attendi il deploy. Render fornisce un indirizzo `https://...onrender.com`.

In alternativa, con **New → Web Service**, scegli il piano Free e configura:

- Build command: `pip install -r requirements.txt`
- Start command: `gunicorn --workers 1 --threads 4 --timeout 120 --bind 0.0.0.0:$PORT app:app`
- Variabili: `DEMO_MODE=1`, `DEMO_USERNAME=demo`, `DEMO_PASSWORD` (una password scelta da te), `APP_SECRET_KEY` (una stringa casuale lunga).

La modalità demo usa un database SQLite locale. I dati e gli allegati possono andare persi quando l'istanza gratuita viene riavviata o sospesa. Usa solo dati inventati.

## Prova su iPhone o Android

Apri l'indirizzo HTTPS, accedi come `demo` e seleziona **Intervista Mobile**. Esegui i tre test di microfono, altoparlante e riconoscimento vocale. Se il riconoscimento web non è disponibile, usa la dettatura della tastiera del telefono. Al termine salva la pipeline e consulta l'elenco.

Da Safari usa **Condividi → Aggiungi alla schermata Home** per installare la PWA. Da Chrome su Android usa **Installa app** o **Aggiungi alla schermata Home**.

## Gemini facoltativo

Per provare la trascrizione AI aggiungi `GEMINI_API_KEY` alle variabili Render. Puoi scegliere il modello con `GEMINI_MODEL`. Senza la chiave, la demo rimane utilizzabile con riconoscimento web, dettatura e inserimento manuale. L'audio elaborato tramite Gemini viene inviato a Google.

## Modalità aziendale locale

Esegui `python -m pip install -r requirements.txt`, quindi configura `.env` usando `.env.example`. Imposta `DEMO_MODE=0`, le variabili SQL e la chiave Flask. Su Windows serve il driver Microsoft ODBC configurato in `ODBC_DRIVER`. Infine avvia con `python app.py`.

Il file `.env` è escluso da Git. Non caricare credenziali, certificati privati, database o allegati sul repository.
