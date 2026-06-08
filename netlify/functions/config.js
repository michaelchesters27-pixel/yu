const { json } = require('./_shared');

exports.handler = async function () {
  return json(200, {
    supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
    productName: 'BTC Smart Money Machine',
    version: 'paid-v7-logout-homepage-polish',
  });
};
