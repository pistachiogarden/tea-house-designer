# Tea House Designer

A cozy 3D designer for buildings made from teardrop pallet racks and uncut 4×8 plywood, set on Mars and modelled on how Mars College builds. It runs in the browser with Three.js.

## What you can do

- Land on Mars, click the ground and put up a whole building, or start from a single rack bay.
- Click a floor, wall, rack or ceiling to add what fits there: furniture, fabric, lights, paint.
- Redesign a building, or just one of its rooms, without changing its size.
- Walk around inside in first person, sit on the couches and open the doors.
- Export a spec sheet and a materials list, or share your exact design as a code or a file.

## Controls

| Input | Action |
|---|---|
| Click | Add things to what you point at |
| Drag | Rotate the view, or move the item you grab |
| Scroll | Zoom, or turn the item you are holding |
| Right-drag / middle-drag | Look around / pan |
| W A S D | Move |
| V | Walk inside |
| Esc | Settings |
| Ctrl Z | Undo |

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run dev
```

`npm run build` writes the finished site to `dist/`.

## Seeds and share codes

A seed always grows the same building from the same choices. Your edits are not part of the seed. A share code (`MRD1.…`) or share file carries the exact design, edits included.

## Credits

Sound effects are public domain (CC0) recordings by Kenney, artisticdude and SketchMan3. The full list is in [public/audio/CREDITS.txt](public/audio/CREDITS.txt).

## License

[MIT](LICENSE). The CC0 sound effects stay in the public domain.
