# DS007-Evaluation-Problem-Suites

Acest document definește o metodă credibilă și repetabilă de a compara KB‑ul sharded cu rutare de
tip echilibru față de baseline‑uri standard VSA/HRR/HDC pe o diversitate de tipuri de probleme. În
acest context, un “tip de problemă” înseamnă un generator de dataset plus un workload de interogări
plus un protocol de evaluare. Generatorul definește structura statistică a faptelor, workload‑ul
definește ce interogări se pun și în ce formă, iar protocolul definește ce metrici se calculează și
sub ce condiții de corupție. Motivul pentru care separăm aceste trei concepte este că sistemele VSA
pot părea că se îmbunătățesc prin schimbarea workload‑ului (de exemplu făcând rutarea trivială), nu
prin îmbunătățirea memoriei și a mecanismelor de rutare.

Metoda de comparație este o ablație controlată. “Controlată” înseamnă că toate strategiile folosesc
același generator de simboluri, aceeași dimensiune vectorială D, aceleași operații de codare și
recuperare, aceeași metodă de cleanup, și același set de query‑uri; doar politica de rutare și
sharding se schimbă. “Ablație” înseamnă că suita de baseline include strategii intermediare care
scot câte un mecanism pe rând, astfel încât îmbunătățirile să poată fi atribuite unei cauze și nu
unei schimbări compuse. Setul minim de baseline este un sistem HRR single‑memory (K=1), subject‑hash
sharding (un baseline determinist de localitate), collision‑greedy one‑pass routing (folosește
informație de interferență fără un punct fix iterativ), și equilibrium routing (best‑response
iterativ cu isterezis și control al sănătății shardului). Motivul pentru acest set este că acoperă
costuri algoritmice crescătoare și utilizare crescătoare de feedback, care este ipoteza critică a
rutării de tip echilibru.

Fiecare scenariu este evaluat în cel puțin două regimuri: necorupt și corupt. “Corupție” înseamnă o
pierdere sau distorsiune controlată aplicată după antrenare asupra memoriilor de shard, asupra
memoriilor de rutare, sau asupra ambelor. Motivul pentru care corupția este obligatorie este că
“robustețea holografică” este o afirmație centrală: degradarea graduală este relevantă doar dacă
evaluarea distruge explicit informație și măsoară curba rezultată. Intensitatea corupției trebuie să
fie un parametru, nu o singură valoare, pentru că semnalul distinctiv este forma curbei de
degradare, nu un singur punct.

Suita este definită ca un manifest de scenarii. Fiecare scenariu are un `id`, un tip de generator,
un tip de evaluare și un bloc de parametri. Tipurile de generator sunt `topics`, `polysemy_alias`,
`arity`, `skew` și `streaming`. Tipurile de evaluare sunt `single_hop` (query‑uri de forma (s, r,
?)), `two_hop` (două pași single‑hop succesivi cu cleanup între ei) și `intersection` (două
constrângeri independente combinate prin superpoziție vectorială înainte de cleanup). Dacă un
inginer nu recunoaște acești termeni, intenția este următoarea: `two_hop` și `intersection` sunt
forme minimale de “raționament” care stresează acumularea de zgomot și combinarea constrângerilor,
exact locul unde sharding ar trebui să conteze dacă face mai mult decât stocare.

```json
[
  {"id":"S01_basic_low_load","generator":"topics","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":1200,"cross_topic_rate":0.02}},
  {"id":"S02_basic_high_load","generator":"topics","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":6000,"cross_topic_rate":0.02}},
  {"id":"S03_cross_topic_heavy","generator":"topics","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":4000,"cross_topic_rate":0.30}},
  {"id":"S04_many_topics","generator":"topics","eval":"single_hop","params":{"D":512,"K":16,"topics":32,"entities_per_topic":32,"relations":24,"facts":6000,"cross_topic_rate":0.05}},
  {"id":"S05_entity_zipf","generator":"skew","eval":"single_hop","params":{"D":512,"K":8,"entities":1024,"relations":16,"facts":6000,"zipf_s":1.1}},
  {"id":"S06_relation_zipf","generator":"skew","eval":"single_hop","params":{"D":512,"K":8,"entities":1024,"relations":64,"facts":6000,"zipf_s":1.2,"skew_target":"relation"}},
  {"id":"S07_one_to_many","generator":"arity","eval":"single_hop","params":{"D":512,"K":8,"entities":1024,"relations":8,"facts":6000,"max_objects_per_sr":12}},
  {"id":"S08_many_to_one","generator":"arity","eval":"single_hop","params":{"D":512,"K":8,"entities":1024,"relations":8,"facts":6000,"max_subjects_per_ro":12}},
  {"id":"S09_polysemy_alias_two_senses","generator":"polysemy_alias","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":4000,"alias_rate":0.05,"cross_topic_rate":0.05}},
  {"id":"S10_two_hop_path","generator":"topics","eval":"two_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":5000,"cross_topic_rate":0.05,"path_length":2}},
  {"id":"S11_intersection_constraints","generator":"topics","eval":"intersection","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":5000,"cross_topic_rate":0.05}},
  {"id":"S12_corrupt_time_mask","generator":"topics","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":4000,"cross_topic_rate":0.05},"corruption":{"target":"memories","type":"time_mask","rates":[0.1,0.3,0.5]}},
  {"id":"S13_corrupt_freq_drop","generator":"topics","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":4000,"cross_topic_rate":0.05},"corruption":{"target":"memories","type":"freq_drop","rates":[0.1,0.3,0.5]}},
  {"id":"S14_streaming_updates","generator":"streaming","eval":"single_hop","params":{"D":512,"K":8,"topics":8,"entities_per_topic":64,"relations":12,"facts":6000,"cross_topic_rate":0.05,"batches":6}}
]
```

Scenariul `S01_basic_low_load` există pentru a valida că toate strategiile funcționează într‑un
regim în care interferența este mică, deoarece un sistem care eșuează acolo este aproape sigur
incorect, nu doar supraîncărcat. Scenariul `S02_basic_high_load` crește raportul
încărcare‑la‑dimensiune pentru a stresa creșterea interferenței, deoarece acesta este regimul în
care sharding nu este o optimizare, ci o necesitate. Scenariul `S03_cross_topic_heavy` crește
linkurile cross‑topic astfel încât indiciile de localitate devin mai slabe și subject‑hash devine
mai puțin aliniat cu structura de interferență; motivul este să testăm dacă rutarea de tip echilibru
descoperă sharduri dincolo de localitate trivială. Scenariul `S04_many_topics` stresează
fragmentarea și selectivitatea routerului prin creșterea numărului de regiuni latente și a numărului
de sharduri, deoarece un router care funcționează doar pentru câteva sharduri grosiere nu rezolvă
problema de scalare.

Scenariile `S05_entity_zipf` și `S06_relation_zipf` introduc distribuții heavy‑tailed. O distribuție
“Zipf” este un power‑law în care un număr mic de itemi sunt extrem de frecvenți iar majoritatea sunt
rari. Motivul pentru care contează este că entitățile și relațiile frecvente acționează ca hub‑uri
de grad mare care creează interferență concentrată și pot domina memoriile de rutare; o metodă de
rutare care funcționează doar sub sampling uniform va eșua sub skew realist. Parametrul `zipf_s`
controlează “greutatea cozii”, iar suita include intenționat valori apropiate de 1 pentru a produce
skew puternic fără a deveni degenerat.

Scenariile `S07_one_to_many` și `S08_many_to_one` stresează aritatea. “Aritate” aici înseamnă
numărul de obiecte distincte per cheie (s, r) sau numărul de subiecți distincti per cheie (r, o).
Aritatea mare forțează sistemul să returneze liste ordonate, nu un singur obiect, și testează dacă
partiționarea în sharduri îmbunătățește comportamentul top‑k și margin‑urile, nu doar top‑1.
Parametrii `max_objects_per_sr` și `max_subjects_per_ro` controlează aritatea maximă pentru graful
generat; motivul pentru plafonare este să păstrăm workload‑ul interpretabil și să evităm eșecul
trivial în care mulțimea adevărată este prea mare pentru a fi recuperată sub orice reprezentare.

Scenariul `S09_polysemy_alias_two_senses` testează ambiguitatea controlată. “Polysemy aliasing”
înseamnă că o fracție din entitățile latente sunt forțate să împartă același identificator de
simbol, deci au aceeași reprezentare vectorială deși aparțin unor contexte latente diferite. Motivul
pentru care este util este că produce un pattern de interferență care nu poate fi rezolvat de o
metodă care se bazează doar pe identitatea simbolului; singura cale de a performa mai bine este să
păstrezi contextele conflictuale din a se suprapune în același shard și să rutezi query‑urile în
contextul corect pe baza vecinătăților (s, r).

Scenariul `S10_two_hop_path` testează acumularea de zgomot pe mai mulți pași de recuperare. Un query
two‑hop calculează un simbol intermediar prin cleanup și apoi interoghează din nou folosind acel
intermediar ca cheie. Motivul pentru care contează este că orice eroare în primul hop poate fi
amplificată în al doilea, iar interferența devine multiplicativă ca efect; sharding‑ul ar trebui să
ajute dacă creează vecinătăți intern consistente care țin ambii pași în regiuni cu interferență
mică. Parametrul `path_length` este fixat la 2 în manifest deoarece este cel mai mic lanț
non‑trivial; lanțuri mai lungi sunt permise, dar trebuie tratate ca stress test, nu ca semnal
primar.

Scenariul `S11_intersection_constraints` testează combinarea constrângerilor. “Intersection” aici
înseamnă obținerea a doi vectori candidați independenți (de exemplu din (s, r1, ?) și (s, r2, ?)) și
combinarea lor prin superpoziție înainte de cleanup. Motivul pentru relevanță este că vectorul
combinat gate‑uiește candidații care satisfac ambele constrângeri, dar doar dacă ambii vectori au
margin suficient peste distractori; sharding‑ul ar trebui să ajute prin creșterea margin‑urilor în
contexte selectate.

Scenariile `S12_corrupt_time_mask` și `S13_corrupt_freq_drop` testează robustețea holografică sub
două modele de corupție calitativ diferite. Time masking elimină aleator o fracție de dimensiuni în
domeniul timp. Frequency dropping elimină aleator o fracție de bins Fourier în domeniul frecvență.
Motivul pentru care ambele sunt necesare este că operațiile de bază ale sistemului sunt definite
natural în domeniul Fourier, deci corupția structurată în frecvență poate dezvălui moduri de eșec pe
care masca uniformă în timp nu le arată.

Scenariul `S14_streaming_updates` testează funcționarea incrementală și drift‑ul. “Streaming”
înseamnă că faptele vin în batch‑uri și KB‑ul este actualizat în timp, cu evaluare după fiecare
batch. Motivul pentru care acest scenariu este necesar este că rutarea de tip echilibru și memoriile
de rutare pot deriva dacă update‑urile sunt doar aditive; scenariul forțează implementarea să
suporte update stabil, reasignare și mentenanță a routerului într‑un regim online.
