# Fűtés-felmérés

Társasházi felmérés: a lakók rögzítik szobánként a termosztáton beállított és a ténylegesen mért hőmérsékletet,
a dashboard pedig fekvés (Déli / Keleti / Nyugati / Északi) és szobaszám szerint mutatja az eltéréseket.

- Specifikáció: [SPEC.md](SPEC.md)
- Felület: statikus oldal (`index.html`, `assets/`), élesben: https://kartacs27.github.io/
- Backend: Supabase (Postgres + Auth), séma: [supabase/schema.sql](supabase/schema.sql)

## Bemutató mód

Ha a `config.js`-ben üres a `supabaseAnonKey`, vagy az URL végére `?demo` kerül, az oldal mintaadatokkal fut,
és minden csak a böngészőben tárolódik.

```bash
python3 -m http.server 8000
# majd: http://localhost:8000/?demo
```

## Telepítés

1. **Supabase projekt** (ingyenes csomag).
2. **Authentication → Sign In / Providers → Email:** a *Confirm email* kikapcsolása.
3. **SQL Editor → New query:** a `supabase/schema.sql` teljes tartalmának bemásolása és futtatása.
4. **`config.js`:** `supabaseUrl` és `supabaseAnonKey` (anon / publishable kulcs – nem titkos).
5. **GitHub Pages:** Settings → Pages → Deploy from a branch → `main` / root.

## Adminisztráció

- **Elfelejtett jelszó, ha a helyreállító kód is elveszett:** Supabase → Authentication → Users →
  a `lakas-...@lakok.futes-felmeres.hu` felhasználó → *Reset password* helyett egyszerűbb törölni a felhasználót
  (a lakás adataival együtt törlődik), és a lakó újra regisztrál; vagy SQL-ben új jelszó:
  `update auth.users set encrypted_password = extensions.crypt('ujjelszo', extensions.gen_salt('bf', 10)) where email = public.apartment_email('3/12');`
- **Saját adatok törlése:** a lakó a Saját lakásom → *Adataim törlése* gombbal maga törölheti (RPC: `delete_my_account`).
- **Adatkezelési tájékoztató:** `#/adatkezeles`; a szervező és a megőrzési határidő a `config.js`-ben (`organizer`, `retention`).
- **Tippek moderálása:** Supabase → Table Editor → `tips` → a sor törlése (a válaszai is törlődnek). A szerző a saját hozzászólását az oldalon törölheti.
- **Jogosulatlan bejegyzés törlése:** Authentication → Users → a felhasználó törlése.
- **Export:** Table Editor → `apartments` / `rooms` → Export to CSV.
