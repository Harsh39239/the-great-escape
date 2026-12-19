'use strict';
// Supabase project that stores player accounts and saves.
// The publishable key is meant to be public: the browser can only call the game's ge_* database
// functions (sign up, log in, load, save, log out). Player data itself is not readable through the API.
const SUPABASE = {
  url: 'https://xlaqpjulqsuimywsrfpy.supabase.co',
  key: 'sb_publishable_5sxcEcf2laZX_Gld1uS0lQ_pkANrGW6',
};
