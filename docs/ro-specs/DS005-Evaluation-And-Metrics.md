# DS005-Evaluation-And-Metrics

Acest document definește ce înseamnă “merge bine” și cum se măsoară. Motivul pentru care evaluarea
este parte din specificație este că VSA/HRR sunt sisteme aproximative; fără metrici și baseline‑uri
fixate, este ușor să obții rezultate aparent bune prin setări favorabile sau prin confuzie între
efecte. Evaluarea trebuie să fie deterministă dată o configurație, iar output‑ul trebuie să fie
suficient de complet pentru a reproduce grafice și comparații.

Unitatea principală de evaluare este query‑ul (s, r, ?) și lista ordonată de candidați. Metricile
obligatorii sunt top‑1 accuracy, recall@k și MRR. Top‑1 accuracy este proporția de query‑uri pentru
care primul candidat este obiectul corect. Recall@k este proporția pentru care obiectul corect apare
în primii k candidați; de ce există: pentru relații 1‑la‑multe, top‑1 poate fi instabil, iar
recall@k arată dacă obiectele corecte sunt în vecinătatea recuperării. MRR (mean reciprocal rank)
este media lui `1/rank` pentru obiectul corect; de ce e util: penalizează puternic cazurile în care
obiectul corect cade mult în listă, dar nu ignoră faptul că uneori apare pe poziția 2 sau 3.

În plus, evaluarea trebuie să raporteze distribuții de similaritate. Similaritatea dintre vectorul
recuperat y și vectorul țintă o este un proxy de semnal, iar similaritatea dintre y și cel mai bun
“distractor” (cel mai apropiat simbol incorect) este un proxy de zgomot. Diferența dintre cele două
este un “margin” care explică de ce cleanup reușește sau eșuează. De ce margin: o diferență mică
poate produce flip‑uri de top‑1 sub mici corupții sau variații numerice, iar margin este mai
informativ decât o acuratețe brută.

Evaluarea trebuie să includă cost și rutare. Pentru sharding, un metric obligatoriu este “shard
hit‑rate”, adică proporția de query‑uri pentru care shardul corect este în top‑m sharduri selectate
de router. De ce contează: un KB poate avea memorie sănătoasă pe sharduri, dar dacă routerul nu
găsește shardurile relevante, rezultatele vor fi slabe indiferent de calitatea memoriei. Costul se
raportează ca număr de operații de binding/unbinding și număr de comparații de similaritate făcute
per query; de ce operații și nu timp: timpul depinde de hardware, iar numărul de operații este
comparabil între rulări.

Seturile de probleme din `tests/eval` trebuie să acopere cel puțin trei tipuri de comportament.
Primul este recuperarea de fapte într‑un KB sintetic cu structură latentă de topicuri, unde
majoritatea faptelor sunt intra‑topic și un procent controlat sunt cross‑topic. Motivul acestui test
este că oferă o “etichetă” latentă care permite măsurarea calității shardurilor, fără a impune o
ontologie explicită. Al doilea este un test de polysemie controlată, unde același simbol de
suprafață apare în două “sensuri” prin vecinătăți de fapte diferite; motivul este că sharding ar
trebui să permită separarea interferenței între sensuri prin plasări diferite sau prin multi‑write
co‑optimizat. Al treilea este un test de raționament ușor multi‑hop, unde răspunsul necesită două
recuperări succesive și o intersecție de constrângeri; motivul este că interferența se acumulează pe
pași, iar sharding ar trebui să îmbunătățească stabilitatea pe lanțuri scurte.

Toate seturile de probleme trebuie rulate în două regimuri: necorupt și corupt. Corupția se aplică
fie memoriei `M_k`, fie simbolurilor, fie ambelor, dar trebuie specificat clar. Intensitatea
corupției trebuie parametrică (de exemplu procentul de dimensiuni mascate sau procentul de bins
Fourier eliminați), iar rezultatele trebuie raportate ca o curbă de degradare. De ce curbe: un
sistem “holografic” se caracterizează prin degradare graduală, iar o singură valoare la o singură
corupție nu poate distinge între o curbă robustă și una fragilă.

Baseline‑urile obligatorii sunt: o singură memorie (fără sharding), sharding prin hashing al
subiectului (o rutare simplă care induce localitate), un heuristic interference‑aware one‑pass (de
exemplu collision‑greedy) și rutarea de tip echilibru. Pentru multi‑write, baseline‑urile
obligatorii sunt o alegere naivă a celui de‑al doilea shard și o alegere co‑optimizată (equilibrium
în doi sloturi). De ce baseline‑uri multiple: îmbunătățirile trebuie atribuite corect cauzei
(sharding în sine, routerul, sau dinamica de echilibru), altfel rezultatul nu este informativ.

Evaluarea trebuie să includă și baseline‑uri la nivel de familie de reprezentare, deoarece
variantele VSA/HDC diferă în mod fundamental ca acuratețe, viteză și memorie chiar înainte de
sharding. În acest repository, un “sistem” este definit ca o pereche (backend de reprezentare,
strategie de rutare/plasare) evaluată pe aceleași dataset‑uri și query‑uri. Lista minimă de sisteme
este: `VSA-HRR-Single`, `VSA-HRR-SubjectHash`, `VSA-HRR-Greedy` și `VSA-Nash` (echilibru). Pentru a
compara cu variante HDC uzuale, lista minimă suplimentară este `VSA-MAP-Single`, `VSA-MAP-SubjectHash`,
`VSA-XOR-Majority-Single` și `VSA-XOR-Majority-SubjectHash`.

Aici HRR înseamnă holographic reduced representations cu chei unitare complexe și binding prin
înmulțire complexă element‑cu‑element. MAP înseamnă hipervectori bipolari cu binding prin
înmulțire element‑cu‑element și superpoziție prin adunare, cu similaritate de tip cosine pentru
cleanup. XOR‑majority înseamnă binding binar (XOR, echivalent cu înmulțirea bipolară) și bundling
prin majoritate‑semn, ceea ce reduce memoria dar poate pierde informație de amplitudine. Aceste
familii sunt incluse deoarece sunt folosite frecvent și deoarece expun moduri diferite de eșec sub
interferență și corupție.

Configurațiile de evaluare trebuie să includă explicit D, K, m (numărul de sharduri interogate),
numărul de fapte N, mărimea vocabularului |E| și |R|, seed‑ul, precum și orice parametri ai
algoritmului de echilibru (ε, număr maxim de iterații, mărimea setului de probe). De ce această
exhaustivitate: în VSA, performanța este extrem de dependentă de raportul dintre încărcare și
dimensiune, iar fără parametri expliciți nu există interpretare corectă a rezultatelor.
