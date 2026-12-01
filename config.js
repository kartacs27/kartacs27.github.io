// Az alkalmazás beállításai. Az anon (publishable) kulcs nem titkos:
// a jogosultságot az adatbázis sorszintű szabályai (RLS) biztosítják.
// Ha a supabaseAnonKey üres, az oldal bemutató módban, mintaadatokkal fut.
window.FUTES_CONFIG = {
  supabaseUrl: 'https://ahevmcwmoertpcrmifbt.supabase.co',
  supabaseAnonKey: 'sb_publishable_KP-e--HZP2v-fl8xb2Ev4g_bndiz31-',

  // Egyeznie kell a supabase/schema.sql apartment_email() függvényével.
  emailDomain: 'lakok.futes-felmeres.hu',

  // Kihez forduljon a lakó, ha a helyreállító kódja is elveszett.
  adminContact: 'a felmérés szervezőjét',

  // Adatkezelési tájékoztató: ki szervezi, és meddig őrizzük az adatokat.
  organizer: 'a felmérés szervezője (504-es lakás)',
  retention: 'legkésőbb 2027. május 31-ig',

};
