# Il Pettine: sito con prenotazioni per parrucchiere

Sito statico (GitHub Pages) con prenotazioni online collegate al Google Calendar del salone.

**Online:** <https://francescolopresti.github.io/parrucchiere/>

## Come funziona
- Il cliente sceglie servizio, giorno e ora. Il sito mostra solo gli orari in cui il servizio ci sta.
- La prenotazione diventa un evento nel Google Calendar del salone e parte l'email di conferma.
- Il promemoria arriva 24 ore prima (3 ore prima per chi prenota all'ultimo momento), con uno scarto fino a un'ora.
- Ogni email contiene il link per annullare: l'evento sparisce dall'agenda e il salone riceve un avviso.

## Cosa blocca l'agenda
Qualsiasi impegno nei calendari di proprietà dell'account, anche di un giorno intero (ferie, festività).
**Le festività non sono automatiche:** per chiudere un giorno basta un evento di un giorno intero.
Non bloccano: compleanni, inviti rifiutati, impegni a orario segnati "Libero", eventi con `#aperto` nel titolo, Google Tasks.
Il sito riceve solo le fasce occupate, mai i titoli degli impegni.

## Cosa modificare
Nome, indirizzo, telefono, orari, servizi, durate e prezzi sono in **`dati/salone.json`**. Lo usano sia il sito sia le email; le modifiche valgono entro circa 15 minuti.
Durate e orari devono essere multipli di 10 minuti.

## Installare il servizio Google
1. Con l'account Google del salone apri <https://script.google.com>, crea un progetto e incolla `backend-google/Code.gs`.
2. Esegui la funzione `setup` e accetta i permessi (Calendar, email, connessione esterna, attivazioni).
3. *Esegui il deployment > Nuovo deployment > App web*, esegui come **Me**, accesso **Chiunque**.
4. Copia l'indirizzo che finisce con `/exec` in `js/config.js`.

Se cambi `Code.gs`: *Gestisci deployment > Modifica > Nuova versione* (l'indirizzo resta lo stesso).

## Limiti
- Un account Gmail gratuito invia circa 100 email al giorno.
- Una sola poltrona: un appuntamento alla volta.
- Massimo 3 appuntamenti futuri per email e 60 prenotazioni online al giorno, contro gli abusi.

## Test
`node --test test/backend.test.js`

Font Sofia Sans e Sofia Sans Extra Condensed: licenza SIL OFL 1.1.
