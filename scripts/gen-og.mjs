import sharp from 'sharp';
const items = [
  ['default', 'OlhaPauta', 'Inteligência Artificial, Tecnologia, Segurança, Negócios e Guias'],
  ['ia', 'IA', 'Modelos, agentes e ferramentas práticas de inteligência artificial'],
  ['tecnologia', 'Tecnologia', 'Big techs, hardware, dispositivos e lançamentos'],
  ['seguranca', 'Segurança', 'Golpes com IA, deepfakes, privacidade e proteção de dados'],
  ['negocios', 'Negócios', 'IA aplicada a empresas, SaaS e futuro do trabalho'],
  ['guias', 'Guias', 'Comparativos, testes reais e tutoriais passo a passo'],
];
for (const [slug, title, sub] of items) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0D0E11"/><stop offset="1" stop-color="#1c2030"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/>
<rect x="80" y="90" width="64" height="8" rx="4" fill="#4F8CFF"/>
<text x="80" y="330" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${slug==='default'?120:140}" fill="#fff" letter-spacing="-4">${title}<tspan fill="#4F8CFF">.</tspan></text>
<text x="80" y="410" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#B8BDCB">${sub}</text>
<text x="80" y="550" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="34" fill="#8A90A2">${slug==='default'?'olhapauta.com.br':'OlhaPauta · olhapauta.com.br'}</text>
</svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(`public/images/og/${slug}.png`);
}
