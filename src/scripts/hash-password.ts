// npm run hash-password -- "mi-contraseña"
// Imprime el hash Argon2id para ADMIN_PASSWORD_HASH (va entre comillas simples en el .env).
// No importa config/env: debe funcionar aunque el .env aún no esté completo.
import { hash } from '@node-rs/argon2';

const contrasena = process.argv[2];
if (!contrasena) {
  console.error('Uso: npm run hash-password -- "mi-contraseña"');
  process.exit(1);
}
if (contrasena.length < 10) {
  console.error('Usa una contraseña de al menos 10 caracteres.');
  process.exit(1);
}

// Parámetros recomendados por OWASP para Argon2id (19 MiB, 2 iteraciones).
const resultado = await hash(contrasena, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
console.log(`ADMIN_PASSWORD_HASH='${resultado}'`);
