# Tea House Designer

A cozy 3D designer for buildings made from teardrop pallet racks and uncut 4×8 plywood, set on Mars and modelled on how Mars College builds. It runs in the browser with Three.js.

## What you can do

- Land on Mars, click the ground and put up a whole building, or start from a single rack bay.
- Click a floor, wall, rack or ceiling to add what fits there: furniture, fabric, lights, paint.
- Size a structure in 12′ steps one way and 8′ steps the other, from 12′ × 16′ to 48′ × 40′. Resizing keeps what is inside.
- Move a whole structure anywhere on the map, with everything in it, and scroll to turn it in 15° steps.
- Extend a structure in whole 8′ sections, 12′ along the beams, with floor, ceiling and walls that match the ones beside them: click an upright, cross brace or floor beam on its edge.
- Floors and ceilings lie on 2×4s set on edge across the orange beams, as they do at the camp. Desks and shelves sit straight on their beams.
- A compass strip along the top follows the camera; click it to face north. On Mars a compass circle marks the centre of the camp, and a light red zone the north-east quadrant that may stay open. Both ground marks can be switched off in Settings.
- Stand a frame right against the Mesa: near its walls it snaps flush, its floor can be raised level with the door, and canvas closes the gap to the roof.
- Redesign a building, or just one of its rooms.
- Park the Mesa, a 33′ 6″ travel trailer built from its real floorplan, beside your buildings: take its roof off, walk in, sit down.
- Or choose Build on Mars and add to the camp as it stands: Chiba with its hang room and hall of screens, the Mesa, the Eagle, the trailers, the pods, the Thunderdome, the Doom Department of Makers, 24 × 24 frames for the Dojo, Colab Communal and Steeping Space, and the Dining Car, 12 × 24, always joined to the Mesa's kitchen door. Make it 24 × 24 and it is the Clubhouse. Its Redesign keeps the Mesa's door and an entrance of its own, where the Mesa's black steps stand once the floor is raised. Furnish Chiba's floors, or put your own building beside it.
- Copy furniture, lights and pods with Ctrl+C and Ctrl+V.
- Build Empty starts on open ground instead. Seeds and saves work for both.
- Walk around inside in first person, sit on the couches and open the doors.
- Export a spec sheet and a materials list, or share your exact design as a code or a file.

## Controls

| Input | Action |
|---|---|
| Click | Add things to what you point at |
| Drag | Rotate the view, or move the item you grab |
| Scroll | Zoom, or turn the item you are holding |
| Right-click a building | Its plywood, uprights, orange beams and 2×4s, counted; click the circle to see the building on its own, built up in seven stages with every part labelled. Export there saves a markdown materials list, or a PDF with a page per stage |
| Right-drag / middle-drag | Look around / pan |
| W A S D | Move |
| V | Walk from where the camera is, looking the same way; V again goes back to building from there |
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
