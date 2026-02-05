# DS003-Representation-And-Operations

Acest document specifică reprezentarea vectorială și operațiile VSA/HRR folosite de proiect, astfel
încât implementările din `src` să fie compatibile cu suitele de test din `tests`. Termenul “vector”
înseamnă un array numeric de lungime D, unde D este dimensiunea hiper‑dimensională. “Ortogonal”
înseamnă “cu produs scalar zero”, iar “aproape‑ortogonal” înseamnă “cu produs scalar mic”; în VSA
presupunem că vectorii simbolurilor sunt aproape‑ortogonali între ei, astfel încât să nu se confunde
la cleanup. De ce D mare: în dimensiuni mari, produsul scalar dintre doi vectori aleatori
normalizați se concentrează în jurul lui zero, iar deviația lui scade aproximativ ca `1/√D`; această
“concentrare” (un efect general numit concentrarea măsurii) înseamnă că similaritățile dintre
simboluri devin previzibile și că separarea semnalului de zgomot poate fi proiectată ca buget, nu
ghicită. Cu D mic, distribuțiile de similaritate sunt prea late, iar cleanup eșuează devreme.

Proiectul folosește HRR cu binding prin convoluție circulară. Convoluția circulară este o operație
care combină doi vectori astfel încât rezultatul să păstreze dimensiunea D și să fie (aproximativ)
invertibil: dacă `c = a ⊛ b`, atunci `a ≈ c ⊛ b^{-1}`. În implementare, binding se calculează
eficient în domeniul Fourier: dacă `FFT(a) = Â` și `FFT(b) = B̂`, atunci `FFT(a ⊛ b) = Â ⊙ B̂`,
adică înmulțire element‑cu‑element. FFT (Fast Fourier Transform) este un algoritm care transformă un
vector din domeniul “timp” în domeniul “frecvență”; de ce folosim FFT: reduce costul de la O(D²) la
O(D log D) și face binding/unbinding operații simple de înmulțire complexă. Notația O(·) (“big‑O”)
descrie cum crește numărul de operații când D crește; de ce o folosim aici: pentru D mare, diferența
dintre D² și D log D este decisivă pentru fezabilitate.

Pentru ca unbinding să fie stabil, simbolurile folosite ca chei trebuie să fie “unitare” în domeniul
Fourier. “Unitar” aici înseamnă că fiecare componentă Fourier are modulul 1 (este un număr complex
pe cercul unitate), iar inversa se obține prin conjugare complexă. De ce contează: dacă cheia nu
este unitară, binding poate schimba norma vectorilor și poate amplifica zgomotul, iar unbinding
devine instabil numeric. Generarea simbolurilor unitare se face prin alegerea aleatoare a unor faze
`θ_i` și construirea unui spectru `exp(j θ_i)`, apoi transformarea înapoi în domeniul timp. “j” este
unitatea imaginară, iar numerele complexe sunt perechi (real, imaginar); de ce acceptăm complex:
este un artificiu tehnic care simplifică inversa și păstrează energia în binding.

Superposition este adunarea vectorilor. O “memorie” holografică este un vector `M` care reprezintă
suma multor fapte: `M = Σ w_f * encode(f)`. Encode(f) este vectorul care rezultă din binding al
componentelor faptei (de exemplu `s ⊛ r ⊛ o`). De ce adunare: este cea mai simplă operație care
păstrează dimensiunea constantă și permite ca fiecare faptă să contribuie “în paralel” la aceeași
memorie.

Interferența (numită uneori “crosstalk”) este zgomotul care apare la recuperare deoarece termeni
necorelați din sumă contribuie și ei la rezultatul unbinding‑ului. Interferența nu este un bug; este
costul fundamental al suprapunerii. De ce o modelăm: întregul proiect de sharding există pentru a
ține interferența sub un prag în care cleanup poate încă separa semnalul de zgomot.

Recuperarea de bază pentru o factă (s, r, o) dintr‑o memorie `M` este `y = M ⊛ s^{-1} ⊛ r^{-1}`, iar
y este o estimare zgomotoasă a lui o. Similaritatea între y și o se măsoară prin cosinus, iar
“cleanup” înseamnă alegerea entității din vocabular cu similaritate maximă față de y. De ce cleanup
este explicit: VSA oferă un vector continuu, dar KB‑ul trebuie să răspundă cu un simbol discret;
cleanup este puntea între cele două.

Cleanup poate fi exact (căutare liniară peste toate entitățile) sau aproximativ (ANN, approximate
nearest neighbor). ANN este o familie de metode care găsesc vecini apropiați fără a verifica toate
punctele. De ce ANN: pentru vocabular mare, căutarea liniară este costul dominant și ar face inutilă
orice optimizare de sharding; de aceea, proiectul trebuie să permită o interfață de cleanup care
poate fi implementată atât exact (pentru teste mici) cât și aproximativ (pentru evaluări mari).

Normalizarea este o decizie critică pentru stabilitate numerică. În acest proiect, se acceptă două
regimuri echivalente în sensul ordinii de scor: fie normalizăm fiecare simbol la normă 1 și folosim
cosinus, fie menținem simbolurile unitare și normalizăm doar rezultatele de recuperare. De ce nu
impunem o singură variantă: implementările pot alege optimizări diferite, dar testele trebuie să
compare scoruri în mod coerent; cosinusul este invariant la scalare și reduce riscul ca decizii de
“gain” să altereze ranking‑ul.

Corupția memoriei este modelată ca pierdere parțială de informație în vector. Două mecanisme sunt
suportate în evaluare: mascare în domeniul timp (zeroing aleator al unor dimensiuni) și eliminare de
componente Fourier (zeroing aleator al unor “bins” de frecvență). “Bin” Fourier este o componentă
din vectorul complex al spectrului. De ce definim ambele: masca în timp modelează pierderi uniforme
de componente, iar bin‑dropping evidențiază faptul că binding/unbinding operează natural în
frecvență și că pierderile structurale pot afecta invertibilitatea; împreună, cele două arată dacă
sistemul este robust la tipuri diferite de degradare.
