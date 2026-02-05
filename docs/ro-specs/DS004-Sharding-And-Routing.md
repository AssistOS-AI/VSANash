# DS004-Sharding-And-Routing

Acest document specifică sharding‑ul, rutarea și algoritmul de descoperire automată a asignărilor
către sharduri. Un “shard” este o instanță de memorie holografică `M_k` care conține o superpoziție
de fapte și care poate fi interogată independent. Dacă avem K sharduri, starea KB‑ului este `{M_0,
..., M_{K-1}}` plus orice structură auxiliară necesară pentru rutare. De ce sharduri independente:
interferența este locală unei memorii; separarea în sharduri este singura metodă directă de a reduce
zgomotul fără a schimba primitivele HRR.

Rutarea la query time trebuie să evite scanarea tuturor shardurilor, altfel câștigul de interferență
este anulat de cost. Proiectul folosește un “router memory” pentru fiecare shard, notat `R_k`, care
este o superpoziție de chei de interogare asociate faptelor din shard. O cheie de interogare pentru
recuperare de tip (s, r, ?) este vectorul `q = s ⊛ r`. `R_k` se actualizează atunci când o faptă
este adăugată sau mutată, prin adunarea cheii sale (eventual cu o pondere). La query time,
shardurile candidate sunt selectate prin similaritatea dintre q și R_k, iar sistemul interoghează
doar top‑m sharduri. De ce această alegere este coerentă: atât indexarea cât și căutarea folosesc
exact aceeași geometrie VSA, deci nu introducem o a doua lume de indexare care ar avea ipoteze
diferite.

O “asignare” este o funcție `A(f) -> {k}` sau `A(f) -> {k1,k2}` pentru multi‑write, iar
implementarea trebuie să o trateze ca stare explicită. În mod implicit, fiecare faptă are o singură
destinație. Multi‑write este permis doar dacă există o regulă de stabilizare comună a celor două
sloturi; de ce: dacă al doilea slot este ales independent, se poate injecta interferență într‑un
shard necorespunzător și se poate reduce sănătatea globală a KB‑ului.

Algoritmul de descoperire a shardurilor este un proces iterativ de mutare a faptelor care
maximizează un scor local. Termenul “best‑response” înseamnă că, pentru o faptă f, evaluăm scorul ei
dacă ar fi scrisă în fiecare dintre câteva sharduri candidate (de exemplu toate K pentru seturi mici
sau un subset filtrat pentru seturi mari) și alegem shardul care maximizează scorul, ținând cont de
starea curentă a shardurilor. “Echilibru” înseamnă că după un număr de treceri nu mai există mutări
care îmbunătățesc scorul cu mai mult decât un prag ε; pragul există pentru că scorurile sunt
zgomotoase, iar mutări foarte mici tind să producă oscilații.

Scorul local trebuie să includă două componente: retrievability proprie și sănătate de shard.
Retrievability proprie pentru o factă (s, r, o) în shardul k este definită ca similaritatea dintre
`o` și `retrieve(M_k, s, r)`, unde `retrieve` înseamnă unbinding HRR. De ce această componentă este
“adevărul” optimizării: obiectivul final este să recuperăm corect obiectul sub cleanup, iar această
similaritate este un proxy direct pentru probabilitatea ca obiectul corect să fie cel mai apropiat
în vocabular. Sănătatea de shard este o penalizare care previne optimizarea unei singure fapte în
detrimentul celorlalte; o definiție implementabilă este scorul mediu al unui set mic de fapte
“probe” din shard, recalculat periodic. De ce probe și nu evaluare completă: evaluarea completă a
tuturor faptelor la fiecare mutare este prea scumpă, iar probele oferă o estimare suficientă pentru
a evita sharduri care se degradează sistematic.

În plus față de cele două componente, scorul poate include un termen de încărcare (load penalty)
care descurajează sharduri suprapopulate. Încărcarea se poate măsura prin numărul de fapte din shard
sau prin norma memoriei `‖M_k‖`. Norma este rădăcina pătrată a sumei pătratelor componentelor și
este o măsură de “energie” a superpoziției; de ce o folosim: într‑o superpoziție de vectori
aproximativ ortogonali, norma crește cu rădăcina numărului de termeni, deci este un proxy simplu
pentru interferență.

Pentru a evita oscilații, algoritmul trebuie să includă isterezis. Isterezis înseamnă că o mutare
este acceptată doar dacă îmbunătățirea scorului depășește ε și dacă shardul sursă nu cade sub un
prag de sănătate. De ce este necesar: într‑un sistem cu zgomot și evaluări aproximative, o politică
“mută dacă e mai bine cu 0.0001” conduce la cicluri de mutări care consumă timp și degradează
stabilitatea.

Dacă proiectul vrea o justificare mai puternică a convergenței, scorul local trebuie proiectat ca o
aproximare a unei funcții globale de potențial. “Funcție de potențial” înseamnă o scalară globală
care crește atunci când orice factă își îmbunătățește scorul printr‑o mutare unilaterală, ceea ce
implică că best‑response converge deoarece nu poate crește la infinit. De ce nu impunem obligatoriu
această proprietate: este dificil de obținut exact cu probe și aproximări, dar un design care tinde
către un potențial reduce riscul de comportament haotic și face debugging‑ul mai ușor.

Rutarea multi‑write trebuie tratată ca o problemă cu două sloturi. Fiecare faptă are două destinații
`(k1, k2)` și o regulă de scriere cu greutăți `(w1, w2)` cu `w1 + w2 = 1`. Scorul local trebuie să
evalueze contribuția celor două destinații împreună, iar la query time sistemul trebuie să caute în
ambele sharduri asociate, nu global. De ce “joint”: redundanța ajută doar dacă cele două plasări
sunt compatibile cu sănătatea shardurilor; altfel, al doilea slot devine un vector de zgomot care
afectează alte fapte.
