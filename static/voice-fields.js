const SERVIZI_VALIDI = [
    "AIVS", "AIVP", "Anti-intrusione", "AI-Video", "Anti-Incendio",
    "Consulting", "Controllo-Accessi", "Cyber", "Foto-Allarme",
    "Manutenzione", "Psim", "Satellite", "Trasformazione",
    "Video-Sorveglianza", "Video-Termiche"
];


function normalizzaTelefono(raw) {
    if (!raw) return "";
    let s = raw.toLowerCase();
    const mappaCifre = {
        "zero": "0", "uno": "1", "una": "1", "due": "2", "tre": "3",
        "quattro": "4", "cinque": "5", "sei": "6", "sette": "7",
        "otto": "8", "nove": "9", "più": "+"
    };
    Object.entries(mappaCifre).forEach(([parola, cifra]) => {
        s = s.replace(new RegExp(`\\b${parola}\\b`, "g"), cifra);
    });
    const hasPlus = s.trim().startsWith("+");
    const soloNumeri = s.replace(/\D/g, "");
    return soloNumeri ? (hasPlus ? "+" + soloNumeri : soloNumeri) : "";
}


function convertiParoleNumeroItaliano(testo) {
    let s = testo.toLowerCase();
    const anniParole = {
        "duemilaventiquattro": " 2024 ", "duemilaventicinque": " 2025 ",
        "duemilaventisei": " 2026 ", "duemilaventisette": " 2027 ",
        "duemilaventotto": " 2028 ", "duemilaventinove": " 2029 ",
        "duemilatrenta": " 2030 ", "duemilatrentuno": " 2031 ",
        "duemilatrentadue": " 2032 ", "duemilatrentatre": " 2033 ",
        "duemilatrentaquattro": " 2034 ", "duemilatrentacinque": " 2035 "
    };
    Object.entries(anniParole).forEach(([k, v]) => {
        s = s.replace(new RegExp(k, "g"), v);
    });

    const numeriParole = [
        ["trentuno", "31"], ["trenta", "30"],
        ["ventinove", "29"], ["ventotto", "28"], ["ventoittomaggio", "28 maggio"], ["ventoitt", "28"],
        ["ventisette", "27"], ["ventisei", "26"], ["venticinque", "25"],
        ["ventiquattro", "24"], ["ventitre", "23"], ["ventitré", "23"],
        ["ventidue", "22"], ["ventuno", "21"], ["venti", "20"],
        ["diciannove", "19"], ["diciotto", "18"], ["diciassette", "17"],
        ["sedici", "16"], ["quindici", "15"], ["quattordici", "14"],
        ["tredici", "13"], ["dodici", "12"], ["undici", "11"], ["dieci", "10"],
        ["primo", "1"], ["nove", "9"], ["otto", "8"], ["sette", "7"],
        ["sei", "6"], ["cinque", "5"], ["quattro", "4"], ["tre", "3"],
        ["due", "2"], ["uno", "1"], ["zero", "0"]
    ];
    for (const [parola, num] of numeriParole) {
        s = s.replace(new RegExp(parola, "g"), ` ${num} `);
    }
    return s;
}


function normalizzaDataChiusura(raw) {
    if (!raw) return "";
    let s = convertiParoleNumeroItaliano(raw);

    const mIso = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (mIso) {
        return `${mIso[1]}-${mIso[2].padStart(2, '0')}-${mIso[3].padStart(2, '0')}`;
    }

    const mNum = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (mNum) {
        return `${mNum[3]}-${mNum[2].padStart(2, '0')}-${mNum[1].padStart(2, '0')}`;
    }

    const mesi = {
        "gennaio": 1, "febbraio": 2, "marzo": 3, "aprile": 4,
        "maggio": 5, "giugno": 6, "luglio": 7, "agosto": 8,
        "settembre": 9, "ottobre": 10, "novembre": 11, "dicembre": 12
    };

    const oggi = new Date();
    const annoCorrente = oggi.getFullYear();
    const meseCorrente = oggi.getMonth() + 1;

    for (const [nomeMese, numMese] of Object.entries(mesi)) {
        if (s.includes(nomeMese)) {
            const idxMese = s.indexOf(nomeMese);
            const primaDelMese = s.slice(0, idxMese);
            const dopoIlMese = s.slice(idxMese + nomeMese.length);

            const numsPrima = primaDelMese.match(/\d+/g) || [];
            const numsDopo = dopoIlMese.match(/\d+/g) || [];

            let giorno = numsPrima.length > 0 ? parseInt(numsPrima[numsPrima.length - 1], 10) : null;
            let anno = null;

            const mAnno4 = dopoIlMese.match(/\b(20\d{2})\b/);
            if (mAnno4) {
                anno = parseInt(mAnno4[1], 10);
            } else if (numsDopo.length >= 2 && numsDopo[0] === "20" && numsDopo[1].length === 2) {
                anno = parseInt("20" + numsDopo[1], 10);
            } else if (numsDopo.length === 1 && numsDopo[0].length === 2) {
                anno = parseInt("20" + numsDopo[0], 10);
            }

            if (!anno) {
                anno = (numMese < meseCorrente) ? (annoCorrente + 1) : annoCorrente;
            }

            const ultimoGiornoMese = new Date(anno, numMese, 0).getDate();
            if (!giorno || giorno < 1) giorno = ultimoGiornoMese;
            if (giorno > ultimoGiornoMese) giorno = ultimoGiornoMese;

            return `${anno}-${String(numMese).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`;
        }
    }

    const soloCifre = s.replace(/\D/g, "");
    if (soloCifre.length === 8) {
        const gg = parseInt(soloCifre.slice(0, 2), 10);
        const mm = parseInt(soloCifre.slice(2, 4), 10);
        const aaaa = parseInt(soloCifre.slice(4, 8), 10);
        if (gg >= 1 && gg <= 31 && mm >= 1 && mm <= 12 && aaaa >= 2020 && aaaa <= 2099) {
            return `${aaaa}-${String(mm).padStart(2, '0')}-${String(gg).padStart(2, '0')}`;
        }
    } else if (soloCifre.length === 6) {
        const gg = parseInt(soloCifre.slice(0, 2), 10);
        const mm = parseInt(soloCifre.slice(2, 4), 10);
        const aa = parseInt("20" + soloCifre.slice(4, 6), 10);
        if (gg >= 1 && gg <= 31 && mm >= 1 && mm <= 12) {
            return `${aa}-${String(mm).padStart(2, '0')}-${String(gg).padStart(2, '0')}`;
        }
    }

    return "";
}

// Salvataggio blindato: recupera sempre qualsiasi testo visualizzato o pronunciato prima del cambio domanda

function normalizzaNumero(str) {
    if (!str) return "";
    let s = str.trim();
    if (s.includes(".") && s.includes(",")) {
        s = s.replace(/\./g, "").replace(",", ".");
    } else if (s.includes(",")) {
        s = s.replace(",", ".");
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
        s = s.replace(/\./g, "");
    }
    const n = parseFloat(s);
    return isNaN(n) ? "" : String(n);
}

function numeroItaliano(parole) {
    const testo = parole.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]/g, '');
    const unita = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
    const decine = ['venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
    const diretto = unita.indexOf(testo);
    if (diretto >= 0) return diretto;
    if (testo === 'una' || testo === 'un') return 1;

    const migliaia = testo.match(/^(.*?)(mille|mila)(.*)$/);
    if (migliaia) {
        const prima = migliaia[1] ? numeroItaliano(migliaia[1]) : 1;
        const dopo = migliaia[3] ? numeroItaliano(migliaia[3]) : 0;
        return prima === null || dopo === null ? null : prima * 1000 + dopo;
    }
    const centinaia = testo.match(/^(.*?)(cento|cent(?=ott))(.*)$/);
    if (centinaia) {
        const prima = centinaia[1] ? numeroItaliano(centinaia[1]) : 1;
        const dopo = centinaia[3] ? numeroItaliano(centinaia[3]) : 0;
        return prima === null || dopo === null || prima > 9 || dopo >= 100 ? null : prima * 100 + dopo;
    }
    for (let i = 0; i < decine.length; i++) {
        const decina = decine[i];
        if (testo === decina) return (i + 2) * 10;
        for (let j = 1; j <= 9; j++) {
            const prefisso = j === 1 || j === 8 ? decina.slice(0, -1) : decina;
            if (testo === prefisso + unita[j]) return (i + 2) * 10 + j;
        }
    }
    return null;
}

function importoDaParole(segmento) {
    const s = segmento.trim().toLowerCase();
    const cifre = s.match(/\d+(?:[.,]\d+)*/g);
    if (cifre?.length === 1) return normalizzaNumero(cifre[0]);
    const parole = s.replace(/[.,!?;:]/g, ' ').split(/\s+/).filter(Boolean);
    for (let i = 0; i < parole.length; i++) {
        const valore = numeroItaliano(parole.slice(i).join(' '));
        if (valore !== null) return String(valore);
    }
    return '';
}


function estraiTreImporti(testoCanone) {
    if (!testoCanone) return ["", "", ""];
    let s = testoCanone.toLowerCase();
    s = s.replace(/\b(zero|nessuno|niente)\b/g, " 0 ");
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*mila\b/g, (_, num) => {
        const val = parseFloat(num.replace(",", "."));
        return isNaN(val) ? num : ` ${val * 1000} `;
    });
    const segmenti = s.split(/€|\beuro\b/);
    if (segmenti.length > 1) {
        const valoriSegmenti = segmenti.map(importoDaParole).filter(v => v !== '');
        if (valoriSegmenti.length >= 2) return [valoriSegmenti[0] || '0', valoriSegmenti[1] || '0', valoriSegmenti[2] || '0'];
    }
    s = s.replace(/€|euro/g, " ");

    const matches = s.match(/\d+(?:[.,]\d+)*/g) || [];
    const valori = matches.map(m => normalizzaNumero(m)).filter(v => v !== "");
    return [
        valori[0] !== undefined ? valori[0] : "0",
        valori[1] !== undefined ? valori[1] : "0",
        valori[2] !== undefined ? valori[2] : "0"
    ];
}


function costruisciPayloadStrutturato(risposteRaccolte) {
    let referente = risposteRaccolte.Referente || "";
    let ruolo = risposteRaccolte.Ruolo || "";

    if (referente && !ruolo) {
        const matchRuolo = referente.match(/^(.+?)(?:,|\s+ruolo|\s+che\s+è|\s+fa\s+il)\s+(.+)$/i);
        if (matchRuolo) {
            referente = matchRuolo[1].trim();
            ruolo = matchRuolo[2].trim();
        }
    }

    const out = {
        codiceCliente: (risposteRaccolte.codiceCliente || "").trim(),
        nomeProspect: risposteRaccolte.nomeProspect || "",
        SitoWeb: (risposteRaccolte.SitoWeb || "").toLowerCase().replace(/\s+/g, ""),
        Indirizzo_Prospect: risposteRaccolte.Indirizzo_Prospect || "",
        Referente: referente,
        Ruolo: ruolo,
        Telefono: normalizzaTelefono(risposteRaccolte.Telefono || ""),
        PreSales: risposteRaccolte.PreSales || "",
        Sales: risposteRaccolte.Sales || "",
        Confidenza: "",
        Servizio: "",
        Tipo_Servizio: "",
        Canone: "",
        CanoneTotale: "",
        ValoreVenditaUT: "",
        data_fine: normalizzaDataChiusura(risposteRaccolte.data_fine || ""),
        Note: risposteRaccolte.Note || ""
    };

    if (risposteRaccolte.Confidenza) {
        const confidenza = risposteRaccolte.Confidenza.toLowerCase().replace(/\b(dieci|trenta|cinquanta|settanta|cento)\b/g, parola => ({dieci: '10', trenta: '30', cinquanta: '50', settanta: '70', cento: '100'})[parola]);
        const mConf = confidenza.match(/\b(10|30|50|70|100)\b/);
        if (mConf) out.Confidenza = mConf[1];
    }

    if (risposteRaccolte.Servizio) {
        const sLower = risposteRaccolte.Servizio.toLowerCase();
        const trovato = SERVIZI_VALIDI.find(s => sLower.includes(s.toLowerCase().replace("-", " ")) || sLower.includes(s.toLowerCase()));
        if (trovato) {
            out.Servizio = trovato;
            const resto = risposteRaccolte.Servizio.replace(new RegExp(trovato.replace("-", "[- ]?"), "i"), "").trim();
            if (resto) out.Tipo_Servizio = resto;
        } else {
            out.Tipo_Servizio = risposteRaccolte.Servizio;
        }
    }

    if (risposteRaccolte.Canone) {
        const [cDelta, cTot, cUT] = estraiTreImporti(risposteRaccolte.Canone);
        out.Canone = cDelta;
        out.CanoneTotale = cTot;
        out.ValoreVenditaUT = cUT;
    }

    return out;
}

