#!/usr/bin/env node
import { generateKeyPairSync } from 'node:crypto';

/**
 * Genera un par de llaves ECDSA P-256 para la Edge Function `sign-transaction`.
 * No escribe archivos en el repositorio para evitar filtración accidental de la llave privada.
 */
const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

console.log('=== Par de llaves ECDSA P-256 generado para Trimexi.com ===\n');
console.log('Configura estos secretos en Supabase (NUNCA los pongas en .env.local ni en VITE_*):\n');
console.log(`supabase secrets set TRIMEXI_SIGNING_KEY_ID="trimexi-ecdsa-p256-v1"`);
console.log(`supabase secrets set TRIMEXI_SIGNING_PRIVATE_KEY_PEM='${privateKey.trim()}'`);
console.log(`supabase secrets set TRIMEXI_SIGNING_PUBLIC_KEY_PEM='${publicKey.trim()}'`);
