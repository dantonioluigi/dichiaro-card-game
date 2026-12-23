// Gli strati dell'icona e lo splash, dalle immagini di resources/. Lo chiama build.sh
// subito dopo capacitor-assets, che queste due cose le fa male:
//
// - scrive gli strati a 48 punti invece che a 108, e li stringe con un margine: sul
//   telefono l'icona esce sfocata e, quando la si trascina, se ne vede il bordo;
// - lo splash fino ad Android 11 e' lo sfondo della finestra, e un'immagine si stira
//   con lo schermo. Qui e' il tondo dell'icona, al centro e della sua misura.
//   (Da Android 12 lo splash lo disegna il telefono, con l'icona.)
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import sharp from "sharp";

const RES = "android/app/src/main/res";
const DENSITA = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const FONDO = "#0b1512"; // lo stesso della finestra e della pagina che si carica

// Le due immagini sono strati interi, da 108 punti: il telefono ne mostra i 72 al centro,
// ritagliati nella forma che usa la marca, e il resto serve quando gli strati si muovono.
for (const [densita, scala] of Object.entries(DENSITA)) {
  for (const strato of ["background", "foreground"]) {
    await sharp(`resources/icon-${strato}.png`)
      .resize(108 * scala)
      .png()
      .toFile(`${RES}/mipmap-${densita}/ic_launcher_${strato}.png`);
  }
}
const icona = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
for (const nome of ["ic_launcher", "ic_launcher_round"]) {
  await writeFile(`${RES}/mipmap-anydpi-v26/${nome}.xml`, icona);
}

// Il tondo: la parte visibile dei due strati, ritagliata a cerchio, 160 punti a 4x.
const { width } = await sharp("resources/icon-background.png").metadata();
const lato = Math.round((width * 72) / 108);
const bordo = Math.round((width - lato) / 2);
const intera = await sharp("resources/icon-background.png")
  .composite([{ input: "resources/icon-foreground.png" }])
  .png()
  .toBuffer();
const quadrata = await sharp(intera)
  .extract({ left: bordo, top: bordo, width: lato, height: lato })
  .resize(640)
  .png()
  .toBuffer();
const cerchio = Buffer.from('<svg width="640" height="640"><circle cx="320" cy="320" r="320"/></svg>');
for (const cartella of await readdir(RES)) {
  if (cartella.startsWith("drawable")) await rm(`${RES}/${cartella}/splash.png`, { force: true });
}
await mkdir(`${RES}/drawable-xxxhdpi`, { recursive: true });
await sharp(quadrata)
  .composite([{ input: cerchio, blend: "dest-in" }])
  .png()
  .toFile(`${RES}/drawable-xxxhdpi/splash_tondo.png`);
await writeFile(
  `${RES}/drawable/splash.xml`,
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="rectangle">
            <solid android:color="${FONDO}" />
        </shape>
    </item>
    <item>
        <bitmap android:gravity="center" android:src="@drawable/splash_tondo" />
    </item>
</layer-list>
`,
);
console.log("Strati dell'icona a 108 punti e splash col tondo al centro.");
