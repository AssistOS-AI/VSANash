# DS002-Data-Model

Acest document fixează modelul de date extern (ce intră și ce iese) pentru KB‑ul vector‑simbolic și
pentru suita de evaluare. Scopul este să putem schimba implementarea internă fără să schimbăm forma
datelor sau semantica testelor. Termenul “KB” (knowledge base) înseamnă o colecție de fapte, iar o
“faptă” înseamnă o afirmație atomică exprimată ca un tuplu (subiect, relație, obiect). Subiectul și
obiectul sunt “entități” (de exemplu `Paris`), iar relația este un “predicat” (de exemplu
`capital_of`). De ce alegem triplete: această formă este suficient de generală pentru multe grafuri
de cunoștințe și se mapează direct pe operațiile HRR de binding/unbinding.

Un “simbol” este un identificator discret care are o reprezentare vectorială asociată.
Identificatorul trebuie să fie stabil și serializabil (de exemplu un string sau un integer), iar
reprezentarea vectorială este derivată determinist din identificator și dintr‑un seed global. Seed
înseamnă o stare inițială a generatorului pseudo‑aleator; de ce îl formalizăm: fără seed controlat,
nu există reproducibilitate, iar evaluările devin imposibil de comparat între commituri.

Există două domenii de simboluri: domeniul entităților și domeniul relațiilor. Aceste domenii pot
împărți aceeași dimensiune vectorială D, dar nu trebuie să împartă aceleași instanțe de simboluri;
de ce separăm: în multe KB‑uri, entitățile sunt mult mai numeroase decât relațiile, iar această
asimetrie contează pentru cleanup și pentru costul de indexare.

O faptă este identificată de un `fact_id` stabil și conține cel puțin `s`, `r`, `o`. Pentru a evita
ambiguitățile, `s`, `r`, `o` sunt identificatori de simboluri, nu vectori. Vectorii sunt generați la
runtime din tabela de simboluri. O faptă poate conține și metadate opționale precum un `weight`
(pondere) și un `timestamp`; de ce acceptăm pondere: aceeași afirmație poate fi mai sigură sau poate
veni din mai multe surse, iar în superpoziție o pondere este o metodă directă de a reflecta această
importanță.

KB‑ul pe disc trebuie să fie reprezentabil ca fișier JSON Lines (JSONL), unde fiecare linie este un
obiect JSON independent. De ce JSONL: permite streaming, concatenare și procesare incrementală fără
a încărca tot setul în memorie. Un rând minim valid are forma de mai jos, iar cheile suplimentare
sunt permise și ignorate de evaluări dacă nu sunt recunoscute.

```json
{"fact_id":"f000001","s":"e:paris","r":"r:capital_of","o":"e:france","weight":1.0}
```

Un “query” este o cerere de recuperare asociativă care specifică o parte din factă și cere
completarea restului. Pentru această versiune, query‑urile suportate sunt de forma (s, r, ?) pentru
recuperarea unui obiect, iar rezultatul este un set ordonat de candidați cu scor. De ce nu cerem
doar top‑1: în grafuri reale există relații 1‑la‑multe (de exemplu `citizen_of`), iar forțarea unui
singur obiect ca “adevăr” maschează comportamentul real al recuperării holografice.

Un rezultat de query este o listă de elemente `(symbol_id, score)` unde `score` este o similaritate
numerică (de obicei cosinusul între vectorul recuperat și vectorul simbolului). Similaritatea
cosinus este produsul scalar normalizat; de ce o folosim: este invariantă la scalare și corespunde
direct cu “cât de aliniate” sunt vectorii în spațiul D‑dimensional. Pentru evaluări, lista trebuie
să fie deterministă dată aceeași configurație (aceeași versiune de cod, aceleași date, același
seed).

“Multi‑write” înseamnă că aceeași faptă este scrisă în mai mult de un shard. În modelul de date,
acest lucru se reprezintă ca o listă de destinații `placements`, fiecare fiind un `shard_id` și o
`write_weight`. De ce includem `write_weight`: dacă scrii aceeași faptă de două ori cu greutate 1.0
în două sharduri, dublezi încărcarea totală și poți deteriora sănătatea shardurilor; împărțirea
greutății este o metodă simplă de a menține un buget de energie constant.

Un “shard assignment” este o funcție care mapează un `fact_id` la una sau două destinații. În regim
de antrenare a rutării (equilibrium routing), assignment‑ul este un rezultat, nu o intrare, și
trebuie să fie serializabil ca JSONL pentru analiză și reproducibilitate. În regim de producție,
assignment‑ul este parte din starea KB‑ului și trebuie versionat împreună cu seed‑ul și cu tabela de
simboluri, altfel o reconstrucție ulterioară a memoriei nu poate fi verificată.
