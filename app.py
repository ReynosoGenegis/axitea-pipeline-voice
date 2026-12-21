from flask import Flask, render_template, request, redirect, url_for, session, jsonify, send_file
import pyodbc
import json
import os
from werkzeug.utils import secure_filename
from datetime import datetime
from docx import Document
from io import BytesIO
from gtts import gTTS
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from typing import Optional

app = Flask(__name__, template_folder='.')
app.secret_key = 'chiave_segreta_molto_sicura'

UPLOAD_FOLDER = 'static/uploads'
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER

if not os.path.exists(UPLOAD_FOLDER):
    os.makedirs(UPLOAD_FOLDER)

# --- CONFIGURAZIONI DATABASE CENTRALIZZATE ---

DB_PIPELINE = {
    'server': '10.20.0.30',
    'database': 'smartsat_co',
    'user': 'usr_smartsat_co',
    'pass': 'usr_smartsat_co'
}

DB_UNICO = {
    'server': '10.20.0.83',
    'database': 'DBUnico',
    'user': 'DevAppUser',
    'pass': 'Sv1luppo!;'
}

# --- CONFIGURAZIONE DOMANDE PER ASSISTENTE VOCALE ---
DOMANDE_PIPELINE = [
    {"campo": "codiceCliente", "pausa_sec": 5, "domanda": "Domanda 1: Qual è il codice cliente, se già censito?"},
    {"campo": "nomeProspect", "pausa_sec": 6, "domanda": "Domanda 2: Qual è il nome dell'azienda prospect?"},
    {"campo": "SitoWeb", "pausa_sec": 5, "domanda": "Domanda 3: Qual è il sito web dell'azienda?"},
    {"campo": "Indirizzo_Prospect", "pausa_sec": 7, "domanda": "Domanda 4: Qual è l'indirizzo e la città del prospect?"},
    {"campo": "Referente", "pausa_sec": 6, "domanda": "Domanda 5: Chi è il referente aziendale e qual è il suo ruolo?"},
    {"campo": "Telefono", "pausa_sec": 6, "domanda": "Domanda 6: Qual è il numero di telefono del referente?"},
    {"campo": "Sales", "pausa_sec": 5, "domanda": "Domanda 7: Chi è il commerciale Sales titolare della trattativa?"},
    {"campo": "Confidenza", "pausa_sec": 5, "domanda": "Domanda 8: Qual è la percentuale di confidenza? Scegli tra 10, 30, 50, 70 o 100 per cento."},
    {"campo": "Servizio", "pausa_sec": 7, "domanda": "Domanda 9: Quale servizio Axitea stai proponendo e di che tipo specifico si tratta?"},
    {"campo": "Canone", "pausa_sec": 7, "domanda": "Domanda 10: Qual è l'importo del delta canone, del canone totale e dell'eventuale vendita una tantum?"},
    {"campo": "data_fine", "pausa_sec": 6, "domanda": "Domanda 11: Qual è la data prevista di chiusura?"},
    {"campo": "Note", "pausa_sec": 12, "domanda": "Domanda 12: Aggiungi ora tutte le note tecniche e commerciali rilevanti per l'offerta."}
]

# --- FUNZIONI DI CONNESSIONE ---

def get_conn_pipeline():
    """Connessione al server .30 (Pipeline e Login)"""
    conn_str = (
        f"DRIVER={{ODBC Driver 17 for SQL Server}};"
        f"SERVER={DB_PIPELINE['server']};"
        f"DATABASE={DB_PIPELINE['database']};"
        f"UID={DB_PIPELINE['user']};"
        f"PWD={DB_PIPELINE['pass']}"
    )
    return pyodbc.connect(conn_str)

def get_conn_unico():
    """Connessione al server .83 (Anagrafica Clienti)"""
    conn_str = (
        f"DRIVER={{ODBC Driver 17 for SQL Server}};"
        f"SERVER={DB_UNICO['server']};"
        f"DATABASE={DB_UNICO['database']};"
        f"UID={DB_UNICO['user']};"
        f"PWD={DB_UNICO['pass']}"
    )
    return pyodbc.connect(conn_str)

# --- FUNZIONI AUDIO & AI ---

def genera_silenzio_mp3(secondi):
    """Genera frame MP3 silenziosi (MPEG1 Layer3, 24kHz, mono) compatibili con gTTS"""
    frame_silenzio = b'\xff\xf3\x84\xc4' + (b'\x00' * 188)
    num_frames = int(secondi * 41.66)
    return frame_silenzio * num_frames

class PipelineVocaleSchema(BaseModel):
    trascrizione_grezza: str = Field(description="Trascrizione integrale di tutto ciò che si sente nell'audio, incluse eventuali risposte dell'utente")
    codiceCliente: Optional[str] = Field(description="Codice cliente numerico se menzionato")
    nomeProspect: Optional[str] = Field(description="Nome dell'azienda prospect")
    SitoWeb: Optional[str] = Field(description="Sito web azienda")
    Indirizzo_Prospect: Optional[str] = Field(description="Indirizzo completo del prospect")
    Referente: Optional[str] = Field(description="Nome e cognome del referente")
    Ruolo: Optional[str] = Field(description="Ruolo aziendale del referente")
    Sales: Optional[str] = Field(description="Nome del Sales")
    Telefono: Optional[str] = Field(description="Numero di telefono")
    Confidenza: Optional[int] = Field(description="Valore intero tra 10, 30, 50, 70, 100")
    Servizio: Optional[str] = Field(description="Valore esatto tra: AIVS, AIVP, Anti-intrusione, AI-Video, Anti-Incendio, Consulting, Controllo-Accessi, Cyber, Foto-Allarme, Manutenzione, Psim, Satellite, Trasformazione, Video-Sorveglianza, Video-Termiche")
    Tipo_Servizio: Optional[str] = Field(description="Dettaglio del tipo servizio")
    Canone: Optional[float] = Field(description="Importo delta canone")
    CanoneTotale: Optional[float] = Field(description="Importo canone totale")
    ValoreVenditaUT: Optional[float] = Field(description="Importo vendita una tantum")
    data_fine: Optional[str] = Field(description="Data chiusura prevista in formato YYYY-MM-DD")
    Note: Optional[str] = Field(description="Riassunto completo delle note tecniche e commerciali")

# --- LOGICA APPLICAZIONE ---

def check_db_login(username, password):
    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        query = "SELECT Login, Nome FROM T_UtentiPuzzleInterni WHERE Login = ? AND Password = ?"
        cursor.execute(query, (username, password))
        user = cursor.fetchone()
        conn.close()
        return user
    except Exception as e:
        print(f"Errore DB Login: {e}")
        return None

@app.route("/")
def index():
    if 'utente' in session:
        return redirect(url_for('dashboard'))
    return render_template("login.html")

@app.route("/login", methods=["POST"])
def login():
    utente = request.form.get("username")
    password = request.form.get("password")
    
    user_data = check_db_login(utente, password)
    
    if user_data is not None:
        session['utente'] = utente 
        session['nome_utente'] = user_data[1] 
        return redirect(url_for('dashboard'))
    else:
        return "<h1>Credenziali errate!</h1><a href='/'>Torna indietro</a>"

@app.route("/dashboard")
def dashboard():
    if 'utente' not in session:
        return redirect(url_for('index'))
    return render_template("dashboard.html", domande_vocale=DOMANDE_PIPELINE)

@app.route("/intervista_mobile")
def intervista_mobile():
    if 'utente' not in session:
        return redirect(url_for('index'))
    return render_template("index.html", domande_vocale=DOMANDE_PIPELINE)

@app.route("/logout")
def logout():
    session.pop('utente', None)
    return redirect(url_for('index'))

@app.route("/scarica_traccia_audio")
def scarica_traccia_audio():
    if 'utente' not in session:
        return redirect(url_for('index'))

    audio_finale = BytesIO()

    tts_intro = gTTS(text="Assistente Pipeline Axitea. Rispondi alle seguenti domande dopo ogni pausa.", lang='it')
    tts_intro.write_to_fp(audio_finale)
    audio_finale.write(genera_silenzio_mp3(2))

    for item in DOMANDE_PIPELINE:
        tts = gTTS(text=item["domanda"], lang='it')
        tts.write_to_fp(audio_finale)
        audio_finale.write(genera_silenzio_mp3(item["pausa_sec"]))

    tts_outro = gTTS(text="Intervista completata. Ora puoi caricare la registrazione nella dashboard.", lang='it')
    tts_outro.write_to_fp(audio_finale)

    audio_finale.seek(0)
    return send_file(
        audio_finale,
        mimetype="audio/mpeg",
        as_attachment=True,
        download_name="Traccia_Domande_Pipeline_Axitea.mp3"
    )

@app.route("/analizza_audio", methods=["POST"])
def analizza_audio():
    if 'utente' not in session:
        return jsonify({"success": False, "error": "Sessione scaduta"}), 401

    file_audio = request.files.get("audio_risposte")
    if not file_audio or file_audio.filename == "":
        return jsonify({"success": False, "error": "Nessun file selezionato"}), 400

    nome_sicuro = secure_filename(file_audio.filename) or "registrazione.webm"
    temp_path = os.path.join(app.config['UPLOAD_FOLDER'], f"temp_{datetime.now().strftime('%H%M%S')}_{nome_sicuro}")
    file_audio.save(temp_path)
    
    dimensione_kb = round(os.path.getsize(temp_path) / 1024, 1)
    print(f"[DEBUG AUDIO] File salvato: {temp_path} ({dimensione_kb} KB)")

    try:
        client = genai.Client()
        uploaded = client.files.upload(file=temp_path)

        elenco_domande = "\n".join([f"- {d['domanda']} -> campo: {d['campo']}" for d in DOMANDE_PIPELINE])
        prompt = f"""
        Ascolta attentamente questo file audio in italiano.
        1. Prima compila 'trascrizione_grezza' trascrivendo tutto il parlato presente nel file.
        2. Poi estrai ogni informazione fornita dal parlante (anche se non segue l'ordine esatto delle domande o se parla a ruota libera) e mappala nei campi corrispondenti.
        
        Campi di riferimento:
        {elenco_domande}

        Regole:
        - Ignora le parole di navigazione vocale pronunciate dall'utente per cambiare domanda (es. "successivo", "avanti", "precedente", "indietro", "termina").
        - Se l'utente è tornato indietro ("precedente") e ha corretto un dato già detto prima, considera valido l'ultimo valore dichiarato.
        - Se il parlante risponde alle domande dell'assistente, estrai le risposte (ignorando il testo delle domande stesse).
        - Per 'Servizio', scegli la voce più vicina dalla lista consentita nello schema.
        - Oggi è il {datetime.now().strftime('%Y-%m-%d')}. Converti eventuali date relative (es. "fine mese prossimo") in YYYY-MM-DD.
        - Lascia null solo i campi effettivamente non menzionati.
        """

        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=[uploaded, prompt],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=PipelineVocaleSchema,
                temperature=0.1
            )
        )

        print(f"[DEBUG GEMINI JSON]: {response.text}")

        client.files.delete(name=uploaded.name)
        if os.path.exists(temp_path):
            os.remove(temp_path)

        return jsonify({"success": True, "dati": json.loads(response.text)})

    except Exception as e:
        print(f"[ERRORE ANALISI AUDIO]: {e}")
        if os.path.exists(temp_path):
            os.remove(temp_path)
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/trascrivi_risposta", methods=["POST"])
def trascrivi_risposta():
    if 'utente' not in session:
        return jsonify({"success": False, "error": "Sessione scaduta"}), 401
    audio = request.files.get("audio")
    if not audio:
        return jsonify({"success": False, "error": "Audio mancante"}), 400
    mime = audio.mimetype
    if mime not in {"audio/mp4", "audio/webm", "audio/ogg", "audio/wav", "audio/mpeg"}:
        return jsonify({"success": False, "error": "Formato audio non supportato"}), 415
    data = audio.stream.read(5 * 1024 * 1024 + 1)
    if not data or len(data) > 5 * 1024 * 1024:
        return jsonify({"success": False, "error": "Audio vuoto o troppo grande"}), 400
    try:
        client = genai.Client()
        response = client.models.generate_content(
            model=os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite"),
            contents=[
                types.Part.from_bytes(data=data, mime_type=mime),
                "Trascrivi fedelmente il parlato in italiano. Restituisci solo il testo pronunciato, senza commenti."
            ],
        )
        return jsonify({"success": True, "testo": (response.text or "").strip()})
    except Exception as error:
        print(f"Errore trascrizione risposta: {error}")
        return jsonify({"success": False, "error": "Trascrizione AI non disponibile. Riprova o usa la tastiera."}), 502

@app.route("/salva_dati_mobile", methods=["POST"])
def salva_dati_mobile():
    if 'utente' not in session:
        return jsonify({"success": False, "error": "Sessione scaduta"}), 401

    dati = request.get_json() or {}

    codice_cliente = (dati.get('codiceCliente') or '').strip()
    nome_prospect = (dati.get('nomeProspect') or '').strip()
    indirizzo = (dati.get('Indirizzo_Prospect') or '').strip()

    # Arricchimento automatico da DBUnico (.83) se manca codice o indirizzo
    if (nome_prospect or codice_cliente) and (not codice_cliente or not indirizzo):
        try:
            conn_u = get_conn_unico()
            cur_u = conn_u.cursor()
            if codice_cliente:
                cur_u.execute("SELECT TOP 1 NAME1, NAME2, NAME3, CODCLIENTE, ORT01, ORT02, PSTLZ, STRAS FROM Pz_ViewDBUnico WHERE CODCLIENTE = ?", (codice_cliente,))
            else:
                cur_u.execute("SELECT TOP 1 NAME1, NAME2, NAME3, CODCLIENTE, ORT01, ORT02, PSTLZ, STRAS FROM Pz_ViewDBUnico WHERE NAME1 LIKE ?", (f'%{nome_prospect}%',))
            row_u = cur_u.fetchone()
            conn_u.close()
            if row_u:
                if not nome_prospect:
                    nome_prospect = f"{row_u.NAME1 or ''} {row_u.NAME2 or ''} {row_u.NAME3 or ''}".strip()
                if not codice_cliente:
                    codice_cliente = row_u.CODCLIENTE or ''
                if not indirizzo:
                    indirizzo = f"{row_u.STRAS or ''}, {row_u.PSTLZ or ''} {row_u.ORT01 or ''} {row_u.ORT02 or ''}".strip()
        except Exception as e:
            print(f"[MOBILE] Avviso arricchimento DBUnico: {e}")

    def pulisci_data(data_str):
        if data_str and str(data_str).strip():
            try:
                return datetime.strptime(str(data_str).strip(), '%Y-%m-%d').date()
            except ValueError:
                return None
        return None

    data_apertura = datetime.now().date()
    data_chiusura = pulisci_data(dati.get('data_fine'))

    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        query = """
            INSERT INTO PreSalesPipeLine 
            (CodiceCliente, ProspectCliente, Indirizzo, ReferenteAziendale, RuoloReferenteAziendale, 
             Sales, PreSales, Confidenza, SitoWeb, DigitalService, TipoDigitalService, Note, 
             CanoneItem, TotaleCanone, TotaleVendita, DataApertura, DataChiusura, DataModifica, Allegato)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        params = (
            codice_cliente or 'N.D.',
            nome_prospect or 'Prospect da Vocale',
            indirizzo or 'N.D.',
            dati.get('Referente') or '',
            dati.get('Ruolo') or '',
            dati.get('Sales') or session.get('nome_utente', ''),
            session.get('nome_utente', ''),
            int(dati.get('Confidenza') or 10),
            dati.get('SitoWeb') or '',
            dati.get('Servizio') or 'Consulting',
            dati.get('Tipo_Servizio') or '',
            dati.get('Note') or '',
            float(dati.get('Canone') or 0),
            float(dati.get('CanoneTotale') or 0),
            float(dati.get('ValoreVenditaUT') or 0),
            data_apertura,
            data_chiusura,
            None,
            None
        )
        cursor.execute(query, params)
        conn.commit()
        conn.close()
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/salva_dati", methods=["POST"])
def salva_dati():
    if 'utente' not in session:
        return redirect(url_for('index'))

    codice_cliente = request.form.get('codiceCliente')
    nome_prospect = request.form.get('nomeProspect')
    indirizzo = request.form.get('Indirizzo_Prospect')
    referente = request.form.get('Referente')
    ruolo = request.form.get('Ruolo')
    sales = request.form.get('Sales')
    presales = request.form.get('PreSales')
    confidenza = request.form.get('Confidenza') or 0
    sito = request.form.get('SitoWeb')
    servizio = request.form.get('Servizio')
    tipo_servizio = request.form.get('Tipo_Servizio')
    canone = request.form.get('Canone') or 0
    canone_totale = request.form.get('CanoneTotale') or 0
    vendita_ut = request.form.get('ValoreVenditaUT') or 0
    Note = request.form.get('Note')

    def pulisci_data(data_str):
        if data_str and data_str.strip():
            try:
                return datetime.strptime(data_str, '%Y-%m-%d').date()
            except ValueError:
                return None
        return None

    data_apertura = pulisci_data(request.form.get('data_inizio'))
    data_chiusura = pulisci_data(request.form.get('data_fine'))
    data_modifica = pulisci_data(request.form.get('data_ultimo_contatto'))

    file = request.files.get('allegato_file')
    nome_file_pulito = None
    if file and file.filename != '':
        nome_file_pulito = secure_filename(file.filename)
        percorso_completo = os.path.join(app.config['UPLOAD_FOLDER'], nome_file_pulito)
        file.save(percorso_completo)

    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        query = """
            INSERT INTO PreSalesPipeLine 
            (CodiceCliente, ProspectCliente, Indirizzo, ReferenteAziendale, RuoloReferenteAziendale, 
             Sales, PreSales, Confidenza, SitoWeb, DigitalService, TipoDigitalService, Note, 
             CanoneItem, TotaleCanone, TotaleVendita, DataApertura, DataChiusura, DataModifica, Allegato)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        params = (codice_cliente, nome_prospect, indirizzo, referente, ruolo,
                  sales, presales, confidenza, sito, servizio, tipo_servizio, Note,
                  canone, canone_totale, vendita_ut, data_apertura, data_chiusura, data_modifica, nome_file_pulito)

        cursor.execute(query, params)
        conn.commit()
        conn.close()
        return "<h1>Dati inviati con successo!</h1><a href='/dashboard'>Inserisci un altro</a>"
    except Exception as e:
        return f"<h1>Errore:</h1><p>{e}</p><a href='/dashboard'>Torna indietro</a>"

@app.route("/elenco")
def elenco():
    if 'utente' not in session:
        return redirect(url_for('index'))
    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        cursor.execute("SELECT Id,CodiceCliente, ProspectCliente, PreSales,Sales, DigitalService, TipoDigitalService, TotaleCanone,TotaleVendita, DataApertura,DataChiusura,Confidenza,Allegato FROM PreSalesPipeLine ORDER BY Id DESC")
        columns = [column[0] for column in cursor.description]
        rows = [dict(zip(columns, row)) for row in cursor.fetchall()]
        conn.close()
        return render_template("elenco.html", pipeline=rows)
    except Exception as e:
        return f"Errore nel recupero dati: {e}"

@app.route("/elimina/<int:id>", methods=["DELETE"])
def elimina(id):
    if 'utente' not in session:
        return "Non autorizzato", 401
    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM PreSalesPipeLine WHERE Id = ?", (id,))
        conn.commit()
        conn.close()
        return "OK", 200
    except Exception as e:
        return str(e), 500

@app.route('/grafici')
def grafici():
    if 'utente' not in session:
        return redirect(url_for('index'))
    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        
        cursor.execute("SELECT PreSales FROM PreSalesPipeLine WHERE PreSales IS NOT NULL AND DataChiusura IS NULL GROUP BY PreSales ORDER BY PreSales")
        lista_presales = [row.PreSales for row in cursor.fetchall()]

        cursor.execute("SELECT PreSales, DataChiusura, Confidenza, DigitalService, TotaleCanone FROM PreSalesPipeLine")
        
        pipeline_data = []
        for row in cursor.fetchall():
            pipeline_data.append({
                "PreSales": row.PreSales if row.PreSales else "Non Assegnato",
                "Stato": "Chiuso" if row.DataChiusura else "Aperto",
                "DataChiusura": str(row.DataChiusura) if row.DataChiusura else None, 
                "Confidenza": int(row.Confidenza) if row.Confidenza else 0,
                "DigitalService": row.DigitalService if row.DigitalService else "Altro",
                "TotaleCanone": float(row.TotaleCanone) if row.TotaleCanone else 0.0
            })
        
        conn.close()
        return render_template('grafici.html', 
                               pipeline_json=json.dumps(pipeline_data), 
                               lista_presales=lista_presales)
    except Exception as e:
        return f"Errore: {e}"

@app.route("/aggiorna_record", methods=["POST"])
def aggiorna_record():
    id_record = request.form.get("id_modifica")
    codice = request.form.get("codiceCliente")
    prospect = request.form.get("nomeProspect")
    sales = request.form.get("Sales")
    presales = request.form.get("PreSales")
    servizio = request.form.get("Servizio")
    tipo_servizio = request.form.get("TipoServizio")
    confidenza = request.form.get("Confidenza")
    canone = request.form.get("CanoneTotale")
    vendita = request.form.get("ValoreVenditaUT")
    delta_canone = request.form.get("deltacanone") or 0
    data_ape = request.form.get("data_inizio")
    data_chiu = request.form.get("data_fine")
    note = request.form.get("note")

    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        
        query = """
            UPDATE PreSalesPipeLine 
            SET CodiceCliente = ?, 
                ProspectCliente = ?, 
                Sales = ?, 
                PreSales = ?, 
                DigitalService = ?, 
                TipoDigitalService = ?, 
                Confidenza = ?, 
                TotaleCanone = ?, 
                TotaleVendita = ?, 
                CanoneItem = ?,
                DataApertura = ?, 
                DataChiusura = ?, 
                Note = ?
            WHERE Id = ?
        """
        
        cursor.execute(query, (
            codice, prospect, sales, presales, servizio, tipo_servizio, 
            confidenza, canone, vendita, delta_canone,
            data_ape if data_ape else None, 
            data_chiu if data_chiu else None, 
            note, id_record
        ))
        
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Errore durante l'aggiornamento: {e}")
        
    return redirect(url_for('elenco'))

@app.route('/genera_word/<int:id_record>')
def genera_word(id_record):
    if 'utente' not in session:
        return redirect(url_for('index'))
    try:
        conn = get_conn_pipeline()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM PreSalesPipeLine WHERE Id = ?", (id_record,))
        row = cursor.fetchone()
        if not row: return "Record non trovato", 404
        columns = [column[0] for column in cursor.description]
        riga = dict(zip(columns, row))
        conn.close()

        servizio = riga.get('DigitalService', 'default')
        template_nome = f"{servizio}.docx"
        template_path = os.path.join('templates_word', template_nome)

        if not os.path.exists(template_path):
            template_path = os.path.join('templates_word', 'default.docx')

        doc = Document(template_path)
        mappatura = {
            "[[CLIENTE]]": str(riga.get('ProspectCliente', '-')),
            "[[CODICE]]": str(riga.get('CodiceCliente', '-')),
            "[[SERVIZIO]]": str(riga.get('DigitalService', '-')),
            "[[CANONE]]": f"{riga.get('TotaleCanone', 0)} €",
            "[[NOTE]]": str(riga.get('Note', '')),
            "[[DATA]]": datetime.now().strftime('%d/%m/%Y')
        }

        for p in doc.paragraphs:
            for chiave, valore in mappatura.items():
                if chiave in p.text:
                    p.text = p.text.replace(chiave, valore)

        for table in doc.tables:
            for row_tab in table.rows:
                for cell in row_tab.cells:
                    for p in cell.paragraphs:
                        for chiave, valore in mappatura.items():
                            if chiave in p.text:
                                p.text = p.text.replace(chiave, valore)

        target = BytesIO()
        doc.save(target)
        target.seek(0)
        filename = f"Offerta_{servizio}_{str(riga.get('ProspectCliente')).replace(' ', '_')}.docx"
        return send_file(target, as_attachment=True, download_name=filename)
    except Exception as e:
        return f"Errore Word: {e}"

# --- RICERCA CLIENTE SU SERVER .83 ---

@app.route('/cerca_cliente', methods=['GET'])
def cerca_cliente():
    codice = request.args.get('codice', '')
    nome = request.args.get('nome', '')
    try:
        conn = get_conn_unico()
        cursor = conn.cursor()
        if codice:
            query = "SELECT TOP 1 NAME1, NAME2, NAME3, CODCLIENTE, ORT01, ORT02, PSTLZ, STRAS FROM Pz_ViewDBUnico WHERE CODCLIENTE = ?"
            cursor.execute(query, (codice,))
        elif nome:
            query = "SELECT TOP 1 NAME1, NAME2, NAME3, CODCLIENTE, ORT01, ORT02, PSTLZ, STRAS FROM Pz_ViewDBUnico WHERE NAME1 LIKE ?"
            cursor.execute(query, (f'%{nome}%',))
        else:
            return jsonify({'success': False})

        row = cursor.fetchone()
        conn.close()

        if row:
            nome_completo = f"{row.NAME1 or ''} {row.NAME2 or ''} {row.NAME3 or ''}".strip()
            indirizzo_completo = f"{row.STRAS or ''}, {row.PSTLZ or ''} {row.ORT01 or ''} {row.ORT02 or ''}".strip()
            return jsonify({
                'success': True,
                'nomeProspect': nome_completo,
                'codiceCliente': row.CODCLIENTE,
                'indirizzo_completo': indirizzo_completo 
            })
    except Exception as e:
        print(f"Errore ricerca DBUnico: {e}")
        return jsonify({'success': False, 'error': str(e)})
    return jsonify({'success': False})

@app.route("/service-worker.js")
def service_worker():
    response = send_file(os.path.join(app.static_folder, "service-worker.js"), mimetype="application/javascript")
    response.headers["Cache-Control"] = "no-cache"
    return response

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Avvia Pipeline Axitea")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5000)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    args = parser.parse_args()
    if bool(args.cert) != bool(args.key):
        parser.error("--cert e --key devono essere forniti insieme")
    app.run(host=args.host, port=args.port, debug=False, use_reloader=False,
            ssl_context=(args.cert, args.key) if args.cert else None)
