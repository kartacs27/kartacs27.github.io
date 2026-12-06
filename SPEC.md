# Fűtés-felmérés – projekt specifikáció

> Állapot: **v1.0 – elfogadásra vár**

## 1. Háttér és cél

A társasházban a lakók panaszkodnak arra, hogy a termosztáton beállított hőmérséklet és a szobában mért
tényleges hőmérséklet eltér egymástól, és ez az eltérés helyiségenként és lakásonként más.

A cél egy **linken megosztható, igényes megjelenésű webalkalmazás**, ahol:

1. minden lakás rögzíti a saját lakására és termosztátjaira vonatkozó adatokat,
2. mindenki csak a **saját** adatait módosíthatja,
3. dashboardokon látszik, hogyan függ az eltérés (delta) a lakás **fekvésétől** és **szobaszámától**.

## 2. Fogalmak

| Fogalom | Jelentés |
|---|---|
| **Fekvés** | Merre néz a lakás. Négy érték: **Déli** (Hungária felé), **Keleti** (Lehel utca felé), **Nyugati** (Csata utca felé), **Északi** (Kartács utca felé). Saroklakás nincs, minden lakásnak pontosan egy fekvése van. |
| **Termosztát / szoba** | Egy helyiség saját termosztáttal. A lakás szobaszáma = termosztátjainak száma (1–4). A helyiségeket nem kell elnevezni: az első mindig a **Nappali**, a többi **1. szoba, 2. szoba, 3. szoba**. |
| **Beállított hőmérséklet** | A termosztáton beállított érték (°C). |
| **Tényleges hőmérséklet** | A szobában mért érték (°C). |
| **Delta (Δ)** | `tényleges − beállított`. **Negatív**: hidegebb a beállítottnál (alulfűtött), **pozitív**: melegebb (túlfűtött). |

## 3. Szerepkörök

| Szerep | Mit tehet |
|---|---|
| **Látogató** (bárki a linkkel) | Belépés nélkül csak a belépést, a regisztrációt és az adatkezelési tájékoztatót látja; a dashboardok, a lista és a Tippek csak belépés után érhetők el. |
| **Lakó** | Regisztrál (lakásszám + jelszó), belép, felviszi és módosítja a saját adatait. |
| **Adminisztrátor** (a szervező) | A Supabase felületén: elfelejtett jelszó visszaállítása, hibás vagy jogosulatlan bejegyzés törlése, adatexport. |

## 4. Funkcionális követelmények

### 4.1 Hozzáférés, regisztráció és belépés

- **A dashboardok csak belépés után láthatók.** Belépés nélkül a nyitóoldal egy rövid bemutatkozás
  Belépés és Regisztráció gombbal; a menüsor rejtve van.
- **Szerkesztéshez kell belépni**, és mindenki csak a **saját** lakása adatait szerkesztheti.
- **Első alkalommal (regisztráció):** lakásszám (csak számjegy, pl. 504) + **keresztnév** + jelszó (min. 6 karakter, kétszer kell begépelni).
  A lakásszám a felhasználói azonosító, egy lakásszámmal csak egyszer lehet regisztrálni.
- **Később:** belépés lakásszám + jelszóval, bármikor, bármelyik eszközről. A böngésző bejelentkezve tartja a lakót.
- **Foglalt lakásszám:** ha valaki olyan lakásszámmal regisztrálna, ami már létezik, hibaüzenetet kap
  („Ez a lakás már regisztrált. Ha a tiéd, használd az »Elfelejtett jelszó« funkciót.”).
- A regisztrációs és a rögzítő oldalon egy rövid tipp: a termosztát legalább 2 napja ugyanarra az értékre legyen beállítva.

### 4.2 Elfelejtett jelszó

E-mail-cím nélkül is működnie kell, ezért **helyreállító kóddal** oldjuk meg:

1. Regisztrációkor a rendszer generál egy rövid, könnyen leírható **helyreállító kódot** (pl. `K7QM-4XPA`).
   Ezt egyszer, jól láthatóan megmutatja, és kéri, hogy a lakó fotózza le vagy írja fel. Le is tölthető.
2. Az **„Elfelejtett jelszó”** oldalon a lakásszám + helyreállító kód megadásával új jelszót lehet beállítani.
   Ekkor a rendszer új helyreállító kódot ad (a régi érvényét veszti).
3. Belépve a „Saját lakásom” oldalon új helyreállító kód is kérhető, és a jelszó módosítható.
4. Ha a kód is elveszett, a szervező a Supabase felületén állítja vissza a jelszót. Az oldal kiírja, kihez kell fordulni.
5. Visszaélés elleni védelem: lakásszámonként korlátozott számú próbálkozás (pl. 5 hibás kód után 15 perc várakozás).

### 4.3 Saját adatok rögzítése és módosítása

| Mező | Típus | Kötelező | Megjegyzés |
|---|---|---|---|
| Lakásszám | szöveg | – | A regisztrációból jön, nem módosítható. |
| Keresztnév | szöveg | igen | Regisztrációkor kell megadni, itt csak módosítható. **Csak a fekvés szerinti lakáslistákban jelenik meg** (és a saját lakás oldalon). |
| Fekvés | 4 nagy, ikonos gomb: Déli / Keleti / Nyugati / Északi, utcanévvel | igen | |
| Emelet | – | – | **A lakásszámból számolódik**, nem kell megadni: a lakásszám emelet + kétjegyű ajtószám (pl. **504** = 5. emelet, 04-es ajtó; földszint: 1–99). |
| Szobák (termosztátok) száma | választó, 1–4 | igen | 1 szobás = nappali; 2 szobás = nappali + 1. szoba; 3 szobás = nappali + 1–2. szoba; 4 szobás = nappali + 1–3. szoba. A helyiségek neve rögzített, nem kell megadni. |
| Szobánként: beállított hőmérséklet | °C, 0,5-ös lépték, 10–30 | igen | +/− gombokkal is állítható (mobilon kényelmes). |
| Szobánként: tényleges hőmérséklet | °C, 0,1-es lépték, 5–35 | igen | |
| Szobánként: **hőérzet** | 3 gomb: 🥶 Hidegebb / 🙂 Pont jó / 🥵 Melegebb | igen | A számok mellett a lakó saját érzete is fontos. |
| Mérés időpontja | dátum + idő | igen | Alapértelmezés: most. |

- A delta minden szoba mellett **azonnal** megjelenik, színkóddal és rövid szöveggel („2,5 °C-kal hidegebb”).
- Lakásonként **egy aktuális mérés** van, amit a lakó bármikor felülírhat (újramérés).
- Mentéskor ellenőrzés: kötelező mezők és értéktartományok.

### 4.4 Dashboardok

Navigáció felül fülekkel: **Összesítő · Déli · Keleti · Nyugati · Északi · Szobaszám szerint · Lista · Saját lakásom**.
Belépés nélkül minden dashboard-útvonal a nyitóoldalra (Belépés / Regisztráció) vezet.

#### a) Összesítő dashboard

1. **KPI-csempék:**
   - kitöltött lakások / szobák száma,
   - házszintű átlagos Δ,
   - a legrosszabb fekvés (legnagyobb negatív átlagos Δ),
   - a szobák hány százaléka hidegebb 1 °C-nál többel a beállítottnál.
2. **Iránytű-diagram:** az épület sematikus felülnézete a négy utcanévvel. Mindegyik oldal az ottani átlagos
   Δ szerint színeződik, és ráírva az átlagos Δ és a lakásszám. Kattintásra az adott fekvés dashboardjára visz.
3. **Hőtérkép – fekvés × emelet:** sorok az emeletek (fentről lefelé), oszlopok a fekvések. A cellákban
   az átlagos Δ és a lakások száma. 3-nál kevesebb lakásból számolt cella halványan jelenik meg (kevés adat).
4. **Átlagos Δ fekvésenként:** vízszintes, 0 körül divergáló oszlopdiagram, hibasávval (min–max).
5. **Átlagos Δ emelet szerint:** ugyanilyen diagram, emeletenként (fentről lefelé).
6. **Beállított és tényleges szórásdiagram:** minden pont egy szoba, színe a fekvés, és egy átló jelzi, hol
   lenne a tökéletes egyezés. Ránézésre kiderül, ki van az átló alatt (hideg) és felett (meleg).
7. **Összesítő táblázat** (rendezhető), soronként egy fekvés, plusz egy „Összes” sor:

   | Fekvés | Lakások | Szobák | Átl. beállított | Átl. tényleges | **Átl. Δ** | Min Δ | Max Δ |
   |---|---|---|---|---|---|---|---|

#### b) Fekvésenkénti dashboard (Déli / Keleti / Nyugati / Északi)

1. **KPI-csempék:** lakások, szobák, átlagos Δ, és ennek eltérése a házátlagtól („0,8 °C-kal hidegebb, mint a házátlag”).
2. **Átlagos Δ szobaszám szerint** ezen a fekvésen belül.
3. **Átlagos Δ helyiség szerint** (nappali, 1. szoba, 2. szoba, 3. szoba).
4. **Lakáslista kártyákon / táblázatban**, átlagos Δ szerint rendezve. Soronként: lakásszám, keresztnév,
   emelet, szobaszám, átlagos Δ, és szobánként egy kis színes „pötty-sor”. Kattintásra lenyílik a lakás
   részletes táblázata:

   | Szoba | Beállított (°C) | Tényleges (°C) | Δ (°C) |
   |---|---|---|---|
   | Nappali | 22,0 | 19,5 | **−2,5** |
   | Hálószoba | 21,0 | 20,6 | **−0,4** |
   | **Lakás átlaga** | 21,5 | 20,05 | **−1,45** |

#### c) Szobaszám szerint

Külön kártya az 1, 2, 3 és 4 szobás lakásoknak, fekvésre szűrhetően. Kártyánként szobánkénti bontás
(Nappali, 1. szoba, 2. szoba, 3. szoba) és egy „Lakás átlag” sor:

| Szoba | Lakás | Átl. beállított | Max beállított | Átl. tényleges | Átl. Δ | Min Δ | Max Δ |
|---|---|---|---|---|---|---|---|

#### d) Lista

Minden lakás egy táblázatban, **fekvés, azon belül szobaszám, majd lakásszám** szerint rendezve, fekvésenkénti
csoportfejléccel. Soronként: szobaszám, lakás, név, emelet, szobánként „beállított → tényleges” és Δ, lakásátlag Δ.

#### e) Saját lakásom

- A saját lakás részletes táblázata, és hogy hol áll a lakás a saját fekvésén és a házon belül
  („a déli lakások közül a 3. leghidegebb”).
- Gomb: *„Adatok módosítása / újramérés”*.

### 4.5 Számítási szabályok

- **Δ szobánként:** `tényleges − beállított`, egy tizedesre kerekítve.
- **Lakás átlagos Δ:** a lakás szobáinak átlaga.
- **Csoportos átlagok** (fekvés, szobaszám, ház): **szobánként súlyozva**, vagyis minden termosztát egy adatpont.
  A táblázatokban a lakásszám (n) mindig látszik, hogy kis mintánál óvatosan értelmezzük az eredményt.
- **Színskála a Δ-ra:**

  | Δ | Szín |
  |---|---|
  | |Δ| ≤ 0,5 °C | zöld (rendben) |
  | −1,5 < Δ < −0,5 | világoskék |
  | Δ ≤ −1,5 | sötétkék (hideg) |
  | 0,5 < Δ < 1,5 | narancs |
  | Δ ≥ 1,5 | piros (túlfűtött) |


### 4.6 Hőérzet

- Szobánként kötelező: **Hidegebb / Pont jó / Melegebb** (adatbázisban −1 / 0 / 1).
- Megjelenik: a lakás szobatáblájában, a Lista celláiban (emoji), a lakáskártyákon.
- Összesítő: **„Hidegnek érzik”** KPI; **Hőérzet fekvésenként** (100%-os sávok); **Érzet és mérés** – átlagos Δ
  érzet-csoportonként (igazolja-e a mérés az érzetet).
- Fekvésenként: hőérzet helyiségenként. Szobaszám szerint: hőérzet-sáv minden sorban.

### 4.6 Megosztás QR-kóddal

- A fejlécben **„📱 Megosztás”** gomb, az összesítő alján egy megosztás-kártya.
- A megnyíló ablakban: QR-kód az oldal linkjével, **Link másolása**, **QR-kód letöltése** (PNG),
  **Kártyák nyomtatása**: névjegykártya méretű (85×55 mm) kártyák kis QR-kóddal és rövid felhívással, A4-en 10 darab, vágójelekkel – postaládákba, hirdetőtáblára.
- A QR-kód a böngészőben készül (beépített könyvtár, nincs külső szolgáltatás).

## 5. Megjelenés („fancy”)

- Modern, letisztult felület: kártyák, lekerekített sarkok, finom árnyékok, sima animációk
  (pl. a számok felpörögnek, a diagramok beúsznak).
- Hőmérséklet-téma: hideg kék–meleg narancs színátmenet a hangsúlyos elemeken.
- **Világos és sötét mód**, a telefon beállítását követi.
- **Mobile-first:** a rögzítés telefonon, nagy gombokkal, egy kézzel is kényelmes. A dashboard asztali gépen tágasabb.
- Magyar felület, magyar számformátum (tizedesvessző, °C).
- Üres állapotok kezelése: amíg kevés az adat, a dashboard ezt barátságosan jelzi („Még csak 3 lakás töltötte ki…”).

## 6. Mérési útmutató (a rögzítő oldalon, lenyitható)

- A termosztát legalább 2 órája (éjszaka óta) ugyanarra az értékre legyen állítva.
- Tényleges hőmérséklet: a termosztát által mért (kijelzett) érték, vagy egy szobahőmérő értéke.
- Szobahőmérőnél: ne közvetlenül radiátor mellett vagy napon, és pár perc várakozás leolvasás előtt.

## 7. Nem funkcionális követelmények

- Regisztrációtól a mentésig kevesebb mint 2 perc.
- Kis terhelés (egy társasház, néhány tucat lakás), ingyenes szolgáltatások elegendők.
- Az oldalt keresőmotorok ne indexeljék (`noindex`).
- A dashboard csak belépés után látható (RLS: a táblák olvasása csak az `authenticated` szerepkörnek engedélyezett), így **a keresztnevet és a lakásszámot csak a regisztrált lakók látják**. Ezt a regisztrációnál jelezzük.
- Rövid adatkezelési tájékoztató a belépő oldalon: milyen adatot gyűjtünk (lakásszám, keresztnév, hőmérsékletek), mire használjuk, ki látja, és hogyan lehet törölni.

## 8. Technikai megoldás

| Réteg | Megoldás |
|---|---|
| Felület | Statikus webalkalmazás (HTML + JS, diagramkönyvtár), **GitHub Pages**-en a `kartacs27/kartacs27.github.io` repóból: https://kartacs27.github.io/ |
| Backend | **Supabase** (ingyenes csomag): Postgres adatbázis + Auth. |
| Azonosítás | Supabase Auth e-mail + jelszó, ahol az „e-mail” a lakásszámból képzett technikai cím (pl. `lakas-3-12@futes.local`). A lakó ebből csak a lakásszámot látja. E-mail-megerősítés kikapcsolva. |
| Jogosultság | Postgres sorszintű biztonság (RLS): **olvasás** csak belépett lakóknak (`authenticated`), **írás** csak a saját sorokra (`owner_id = auth.uid()`). |
| Jelszó-helyreállítás | Supabase Edge Function: ellenőrzi a lakásszám + helyreállító kód párost (a kódot csak hash-elve tároljuk), majd beállítja az új jelszót. |

### Adatmodell

```
apartments
  id (uuid, PK)
  owner_id (uuid → auth.users, egyedi)
  apartment_no (szöveg, egyedi)
  first_name (szöveg)
  orientation ('S' | 'E' | 'W' | 'N')
  floor (szám, opcionális)
  measured_at (időbélyeg)
  created_at, updated_at

recovery_codes   -- nem olvasható kliensről
  apartment_id (→ apartments.id), code_hash, created_at, failed_attempts, locked_until

rooms
  id (uuid, PK)
  apartment_id (→ apartments.id, törlődik a lakással)
  position (sorszám)
  label (szöveg: 'Nappali' vagy 'N. szoba', a sorszámból képezve)
  set_temp (numeric, °C)
  actual_temp (numeric, °C)
  delta (számolt: actual_temp − set_temp)
```

## 9. Teendők a szervezőnél (Supabase)

1. Regisztráció a supabase.com oldalon, egy új projekt létrehozása (ingyenes csomag, EU régió).
2. Az Auth beállításoknál az e-mail-megerősítés kikapcsolása.
3. Az elkészített SQL-szkript lefuttatása (táblák és jogosultságok).
4. A projekt URL-jének és nyilvános (anon) kulcsának átadása. Ezek nem titkosak, a jogosultságot az RLS biztosítja.

## 10. Mérföldkövek

1. ✅ Specifikáció (ez a dokumentum).
2. Adatbázisséma + jogosultságok (SQL-szkript).
3. Belépés / regisztráció / elfelejtett jelszó + adatrögzítő felület.
4. Dashboardok (összesítő, fekvésenkénti, saját lakás).
5. Tesztelés minta-adatokkal és néhány lakóval.
6. Közzététel GitHub Pages-en, link kiküldése.
