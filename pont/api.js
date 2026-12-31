// Remplace l'accès au système de la Liseuse : c'est Ma Comptabilité, autour d'elle, qui répond (src/liseuse.js).
const hote = window.parent.__pontLiseuse;
export const api = { ...hote, readPdf: async (chemin) => new Uint8Array(await hote.readPdf(chemin)) };
