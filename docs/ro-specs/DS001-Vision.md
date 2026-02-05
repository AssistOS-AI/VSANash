# DS001-Vision

Acest proiect definește o bază de cunoștințe (KB, knowledge base) implementată în regim
vector‑simbolic și “holografic”, cu stocare sharded (împărțită în sub‑memorii) și cu rutare automată
a faptelor către sharduri. “Vector‑simbolic” înseamnă că entitățile și relațiile nu sunt obiecte
discrete într‑un tabel, ci vectori de dimensiune fixă care se compun prin operații algebrice.
“Holografic” înseamnă că multe fapte sunt suprapuse (adunate) în aceeași memorie, iar informația
fiecărei fapte este distribuită pe toate componentele vectorului; dacă pierzi o fracție din
componente, toate faptele devin mai zgomotoase, dar niciuna nu dispare brusc. Motivul pentru care
această alegere este interesantă ingineresc este că permite stocare și asociere aproximativă cu cost
aproape constant pe faptă, dar doar atât timp cât interferența (zgomotul produs de suprapunere)
rămâne sub un buget controlabil.

Ținta practică este să păstrăm proprietatea holografică în regim de încărcare mare, evitând colapsul
curățării (cleanup) cauzat de interferență. Cleanup este pasul prin care un vector “noisy” obținut
prin recuperare este proiectat înapoi pe cel mai apropiat simbol cunoscut (de exemplu cea mai
apropiată entitate), pentru a obține un rezultat discret. De ce este critic: dacă distribuția de
similarități dintre candidat și simbolurile din vocabular devine aproape plată din cauza
interferenței, cleanup devine practic aleator, iar sistemul încetează să fie util.

Sharding este mecanismul structural principal pentru controlul interferenței. Un shard este o
memorie separată, de aceeași dimensiune vectorială, care stochează o sub‑mulțime de fapte. Dacă pui
toate faptele într‑o singură superpoziție, interferența crește aproximativ cu rădăcina încărcării,
iar un prag practic este inevitabil. Dacă împarți faptele în K sharduri, încărcarea per shard scade,
iar pragul de colaps se deplasează. De ce nu este suficient “hash sharding”: o partiție arbitrară
poate produce sharduri cu interferență mare tocmai în zonele de utilizare, iar la query time ai
nevoie de rutare eficientă către puține sharduri, altfel câștigul se pierde prin scanarea tuturor
shardurilor.

Proiectul folosește primitive VSA/HDC/HRR. VSA (Vector Symbolic Architectures) și HDC
(Hyperdimensional Computing) sunt familii de tehnici în care simbolurile sunt vectori (de obicei
aproape ortogonali), iar compoziția simbolică se face prin “binding” (legare) și “superposition”
(suprapunere). HRR (Holographic Reduced Representations) este o instanță clasică în care binding se
realizează prin convoluție circulară (sau echivalentul ei în domeniul Fourier), iar unbinding este
operația inversă aproximativă. De ce alegem aceste primitive: ele au implementări simple, sunt
stabile numeric, și oferă o relație directă între încărcare și degradarea performanței, ceea ce face
posibilă proiectarea pe baza unui buget de interferență.

O axă centrală este rutarea automată către sharduri printr‑o dinamică de tip best‑response care
caută un punct fix (“echilibru”). În limbaj strict ingineresc, “best‑response” înseamnă că, pentru o
faptă candidat, evaluăm câteva destinații posibile și o mutăm în shardul în care scorul local de
recuperare este mai bun, condiționat de starea curentă a shardurilor. “Echilibru” înseamnă că, după
iterații, nu mai există mutări locale care îmbunătățesc scorul peste un prag; nu este nevoie de
interpretări economice, iar termenul este folosit pentru a desemna un criteriu de oprire robust. De
ce acest framing merită: plasarea unei fapte într‑un shard schimbă zgomotul pentru celelalte fapte
din acel shard; deci există externalități reale, iar o politică de rutare care ignoră acest lucru
tinde să creeze sharduri “toxice” în care performanța scade abrupt.

Sistemul trebuie să susțină trei clase de sarcini, cu aceleași reprezentări de bază. Prima este
stocare și recuperare de fapte de forma (subiect, relație, obiect) cu recuperare aproximativă și
cleanup discret. A doua este rutare de query către un număr mic de sharduri folosind o structură de
indexare vectorială compatibilă cu VSA (un “router memory” holografic), pentru a evita scanarea
completă. A treia este raționament ușor, în sens de compoziții multiple de recuperare și intersecție
de constrângeri, unde shardurile reduc acumularea de zgomot prin restrângerea contextului de
căutare.

Criteriul de succes al proiectului este comparativ și verificabil. “Puterea modelului” înseamnă că,
la aceleași primitive HRR și același buget de dimensiune D, sharding cu rutare de tip echilibru
produce curbe de degradare mai bune decât un baseline standard (o singură memorie, sau sharding prin
hashing), atât în regim necorupt cât și sub corupții controlate ale memoriei (mascare de dimensiuni
sau pierdere de componente în domeniul Fourier). De ce insistăm pe comparații: fără un baseline,
orice sistem VSA poate părea “bun” doar pentru că problema e prea mică sau pentru că setările sunt
favorabile.

Seria DS0xx din acest director este o specificație pragmatică pentru ingineri. Fiecare document
definește termenii pe care îi folosește, explică de ce există (nu doar cum se implementează), și
fixează interfețe și criterii de testare astfel încât o implementare în `src` și o suită de teste în
`tests` să poată fi construite incremental fără decizii ad hoc.
