# Backlog de Review Antigravity — VSANash

**Data**: 2026-02-05 (actualizat)  
**Reviewer**: Antigravity AI  
**Scope**: DS001–DS007, `src/`, `tests/`

Acest fișier urmărește doar elementele rămase deschise în review. Orice a fost deja reparat în
codebase este omis intenționat, ca să păstrăm documentul acționabil.

## 1. Definiții folosite aici

Marja este definită ca `best(correct) − best(distractor)` unde “best” înseamnă cel mai mare scor de
similaritate cosine dintre răspunsurile corecte și, respectiv, cel mai mare scor dintre candidații
greșiți. O marjă mare înseamnă că cleanup are mai multă „rezervă” înainte ca interferența să facă
nearest neighbor să se schimbe.

Interferența este zgomotul de retrieval indus de superpoziție: fapte fără legătură contribuie cu
energie reziduală care supraviețuiește unbinding-ului și concurează cu semnalul țintă în cleanup.

## 2. Elemente deschise

### 2.1 Export CSV pentru agregate (`tests/eval/runEval.mjs`)

De ce: UI-ul de terminal este bun pentru lucru interactiv, dar experimentele comparative lungi au
nevoie de artefacte stabile care pot fi comparate (diff), plottate și urmărite în sweeps de
parametri.

Ce: Adaugă un flag `--csv path.csv` care scrie un rând per rezultat (scenariu × sistem × condiție),
plus un rând per intrare din „overall summary”. Include suficienți parametri de configurare ca CSV-ul
să fie auto-descriptiv (scenario id, backend, strategy, D, K, corruption tag, batch, topM, topK,
fast/full).

Decizie: Neimplementat încă, pentru că output-ul JSON prin `--out` există și este suficient pentru
tuning interactiv.

### 2.2 Export per-query pentru debugging (`tests/eval/workerStrategy.mjs`, `tests/eval/runEval.mjs`)

De ce: Agregatele ascund modurile de eșec. Când o strategie „se prăbușește”, trasările per-query sunt
cel mai rapid mod de a verifica dacă eșecul vine din erori de routing, ambiguitate de cleanup sau
acumulare de zgomot în multi-hop.

Ce: Adaugă un flag `--per-query path.jsonl` care înregistrează rezultate la nivel de query ca JSONL
(o linie per query), ca să evităm consum de memorie nelimitat. Fiecare înregistrare ar trebui să
includă scenario id, system id, tipul de query, setul de răspunsuri, top-k id-uri prezise și
decompunerea marjei (`bestAnswer`, `bestWrong`, `margin`).

Decizie: Neimplementat încă, pentru a păstra runtime-ul și dimensiunea output-ului mici în modul
default.

### 2.3 Scenarii extinse pentru scalare (`src/eval/scenarios.mjs`)

De ce: Setul default de scenarii este făcut pentru iterație rapidă. Nu testează complet trade-off-ul
pentru vocabulare foarte mari sau pentru schimbarea dimensiunii vectorilor `D`.

Ce: Adaugă o listă de scenarii „extended” care este opt-in (nu parte din rularea default), astfel
încât `npm run eval` să rămână responsiv. Adăugiri sugerate: un scenariu cu vocabular mare (|E| >
10k) și mai multe variante de `D` (de exemplu 256/512/1024) pentru cel puțin o configurație low-load
și una high-load.

Decizie: Neimplementat încă, pentru a evita transformarea eval-ului default într-un benchmark de
mai multe minute.

## 3. Ordine recomandată

Mai întâi implementează exportul CSV, pentru că îmbunătățește reproductibilitatea fără să schimbe
logica de evaluare. Apoi implementează per-query JSONL, pentru că îmbunătățește debugging-ul când o
strategie eșuează. La final, adaugă scenariile extinse în spatele unui flag explicit, pentru că sunt
utile, dar costisitoare prin design.

