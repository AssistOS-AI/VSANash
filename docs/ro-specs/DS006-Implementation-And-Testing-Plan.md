# DS006-Implementation-And-Testing-Plan

Acest document descrie un plan de implementare în `src` și un plan de testare în `tests` care sunt
suficiente pentru a demonstra, în mod comparativ, avantajul sharding‑ului cu rutare de tip echilibru
față de o implementare standard VSA/HDC/HRR (o singură memorie sau rutare simplă). Termenul “plan”
înseamnă o secvență de livrabile verificabile care reduc riscul tehnic prin izolarea dependențelor:
primitivele matematice vin primele, apoi memoria, apoi rutarea, iar evaluarea vine doar după ce avem
determinism și corectitudine locală.

Implementarea din `src` trebuie să fie organizată pe axe de responsabilitate, nu pe “feature‑uri”,
pentru că în VSA orice schimbare numerică se propagă peste tot. Un modul de primitive VSA/HRR
trebuie să existe separat de KB, astfel încât testele să poată valida operațiile fără a construi
sharduri sau dataset‑uri. Un modul de KB trebuie să definească ce înseamnă o factă, o memorie, un
shard și o interfață de cleanup, astfel încât algoritmii de sharding să fie injectabili ca
strategie, nu împletiți în codul de stocare.

Etapa 1 implementează primitivele din DS003 într‑un mod determinist. În `src/vsa` trebuie să existe
un generator de simboluri determinist din `symbol_id` și `seed`, un API de binding/unbinding care
funcționează în domeniul Fourier (sau o alternativă echivalentă numeric), un API de superpoziție și
un API de similaritate cosinus. “Determinist” înseamnă că pentru aceiași parametri și aceeași
platformă, rezultatele binare sunt identice; de ce este o cerință: fără determinism nu se poate
detecta o regresie, iar o “regresie” înseamnă o degradare a comportamentului față de o referință (de
exemplu o versiune anterioară), deci eval‑urile nu pot fi comparate între commituri. În această
etapă trebuie stabilit și un format intern de vector (real sau complex), plus conversii dacă sunt
necesare pentru FFT.

Etapa 2 implementează memoria și cleanup. În `src/kb` trebuie să existe o structură `Memory` care
poate primi operații de scriere `write(encodedFact, weight)` și operații de recuperare
`retrieve(queryKey)` care întorc un vector y. Cleanup trebuie să fie o interfață, nu un singur
algoritm: o variantă exactă pentru teste mici și o variantă aproximativă pentru evaluări mari.
Termenul “cleanup aproximativ” este acceptabil doar dacă păstrează ranking‑ul aproximativ în mod
stabil; de ce: un cleanup care introduce erori dominate de indexare poate ascunde sau falsifica
efectele sharding‑ului.

Etapa 3 implementează shardurile și routerele. Un `Shard` conține `M_k` (memoria de fapte) și `R_k`
(router memory pentru chei). Un `ShardedKB` conține o listă de sharduri și o politică de rutare la
query time care selectează top‑m sharduri pe baza similarității dintre `q` și `R_k`. m trebuie să
fie configurabil și să existe un mod “m=K” folosit doar pentru validare și debugging. De ce includem
acest mod: permite separarea erorilor de router (shardul relevant nu a fost selectat) de erorile de
memorie (shardul a fost selectat, dar recuperarea a eșuat).

Etapa 4 implementează strategiile de asignare și algoritmul de echilibru. În `src/sharding` trebuie
să existe cel puțin patru strategii: fără sharding (K=1), sharding prin hashing al subiectului, un
heuristic interference‑aware one‑pass (collision‑greedy) și rutarea de tip echilibru din DS004 cu
isterezis ε și cu un set de probe pentru sănătatea shardului. Implementarea echilibrului trebuie să
fie capabilă să ruleze incremental pe batches de fapte și să salveze un assignment intermediar. De
ce incremental: în seturi mari, un algoritm care necesită să încarce tot dataset‑ul și să
recalculeze tot la fiecare pas nu este realist.

Etapa 5 implementează multi‑write co‑optimizat ca extensie, nu ca default. Fiecare factă poate avea
două destinații și două ponderi care însumează 1. Regula de evaluare a mutărilor trebuie să
considere perechea de destinații ca o singură decizie locală, iar la query time trebuie să existe un
mod explicit de căutare “în cele două sharduri asociate”. De ce este important acest mod: dacă
sistemul caută în toate shardurile pentru a recupera o faptă multi‑write, multi‑write devine o scuză
pentru scanare completă și maschează problema reală de rutare.

Testarea din `tests` se împarte în unit testing și evaluare end‑to‑end. Unit testing înseamnă teste
care validează un modul în izolare, cu intrări mici și proprietăți precise; de ce este necesar: VSA
este sensibil la erori de implementare care nu se văd imediat în metrici agregate, iar un singur
semn greșit în unbinding poate “merge” pe un dataset mic și să eșueze complet în evaluări. În
`tests/unit` trebuie să existe teste pentru inversibilitatea aproximativă a binding/unbinding,
pentru invarianta de normă a cheilor unitare, pentru stabilitatea similarității cosinus și pentru
determinismul generatorului de simboluri sub seed.

Evaluarea din `tests/eval` trebuie să demonstreze explicit avantajul sistemului față de
baseline‑uri. Un “baseline standard VSA/HDC/HRR” înseamnă aceeași reprezentare și aceleași operații,
dar cu o singură memorie superpozată (fără sharduri) sau cu sharding prin hashing fără optimizare de
interferență. De ce trebuie ținut constant restul: altfel nu putem atribui câștigul sharding‑ului,
iar comparația devine neștiințifică. Suita de eval trebuie să includă generatorul de KB sintetic cu
topicuri latente, testul de polysemie controlată și testul de multi‑hop reasoning din DS005, fiecare
rulat pentru mai multe configurații de (D, K, N, procent cross‑topic) și pentru mai multe niveluri
de corupție.

Output‑ul evaluării trebuie să includă fișiere machine‑readable și rezumate umane.
“Machine‑readable” înseamnă un format care poate fi parsat direct de programe fără interpretare
umană. Un format recomandat este JSON pentru rezultate per query și CSV pentru agregate per
configurație, plus un sumar text cu metrici și parametri. De ce output stratificat: JSON permite
re‑analiză și diagrame custom, CSV permite comparare rapidă între rulări, iar sumarul text permite
triere rapidă a regresiilor în CI, unde “CI” (continuous integration) înseamnă rulări automate ale
testelor la fiecare commit.

Un criteriu minim de “gata” pentru implementare este existența unui script de evaluare care, pe un
set mic de dimensiuni (de exemplu D mic și N mic), reproduce calitativ ordinea așteptată a
strategiilor: single‑memory este cel mai fragil la încărcare și corupție, subject‑hash este un
baseline puternic dar sub‑optimal, iar echilibrul este mai robust atât în acuratețe cât și în curbe
de degradare. De ce acceptăm “calitativ” la început: în faza inițială, variabilitatea numerică și
dimensiunile mici pot face valorile absolute volatile, dar ordinea între strategii este un semnal
puternic că designul este corect.
