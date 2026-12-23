# Don't Fall

Gioco di arrampicata 3D nel browser. Sei un astronauta giocattolo: parti dal tappeto della cameretta, esci dal lucernario e sali fino alla Luna. Se cadi, risali da dove atterri.

**[Gioca](https://marcosegato854.github.io/dont-fall/)** (servono tastiera e mouse)

## Modalità

- **A piedi:** 154 metri tra cameretta, tetti, nuvole e spazio. Sprint e salti alti consumano fiato, che recuperi a terra. Il rosa segna le scorciatoie, e ci sono 12 stelle facoltative.
- **Pogo:** 66 metri su un percorso a parte, dove conta il ritmo. La palestra serve per allenarsi e per regolare la fisica.

Non ci sono checkpoint, ma la scalata si salva da sola nel browser.

## Comandi

| Tasto | A piedi | Pogo |
|---|---|---|
| `WASD` o frecce | Movimento | Direzione |
| `Spazio` | Salto: più lo tieni, più sali | Tienilo per rimbalzare, premilo quando l'anello è verde per salire di più |
| `Shift` | Sprint | |
| Mouse, rotellina | Visuale, zoom | Visuale, zoom |
| `Esc` | Pausa | Pausa |

## Sviluppo

Serve Node 22.18 o più recente.

```
npm install
npm run dev      # http://localhost:5180
npm test
npm run build
```

Fatto con Three.js, Rapier, TypeScript e Vite.

I percorsi sono in [src/level.ts](src/level.ts) (a piedi) e [src/pogo/course.ts](src/pogo/course.ts) (pogo). Nei test un bot completa il percorso a piedi e prova ogni salto del pogo: se una modifica rende un passaggio impossibile, `npm test` fallisce.

Ogni push su `main` esegue i test e, se passano, pubblica il gioco su GitHub Pages.
