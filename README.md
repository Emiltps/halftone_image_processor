# Halftone Image Processor

Turn images into layered halftone dots, in CMYK or your own ink colours, and export them as SVG, PNG or JPG. Misalign the inks for a hand-printed look, or animate between settings and download an MP4. Use it in the browser with a live preview, or from the command line for whole folders.

**[Open the app](https://emiltps.github.io/halftone_image_processor/)**

![The app showing a halftone of four coloured balls in three slightly misaligned inks, with the ink controls and two animation frames](docs/app.png)

## Get started

To use the app, [open it in your browser](https://emiltps.github.io/halftone_image_processor/). There is nothing to install.

To run it yourself, or to use the command line, you need [Node.js](https://nodejs.org) 24 or newer.

```sh
git clone https://github.com/Emiltps/halftone_image_processor.git
cd halftone_image_processor
npm ci
npm run dev
```

Open the address it prints, then drop an image on the page. Images are processed in your browser and never uploaded.

## Choose a look

Choose My colours to print with 2 to 6 inks of your own, as in riso or screen printing. Pick each colour yourself, or find colours in the image. Every part of the image is matched to the closest mix of those inks, including the colours they make where dots overlap. A dark ink gives deeper shadows.

For a hand-printed look, raise Misalignment. Each ink moves its own way, except the darkest, which keeps the picture readable. Choose Shuffle directions until you like the result. In an animation, inks slide between the places they have in each frame, so you can start them apart and let them line up.

Flat photos often need more contrast to work well as dots. Brightness changes the midtones and keeps white paper clean. Crop uses the original image, so a small part of a large photo keeps its detail.

## Download a picture

Download the result as SVG to scale or edit it, or as PNG or JPG at the size you choose. Dots are drawn at the final size, so large pictures stay sharp. The limit is 12,000 pixels on the long edge and 80 megapixels in total. For print, multiply the size in inches by 300: A3 is 3508 x 4961 pixels.

## Make an animation

1. For Reels, Stories or TikTok, choose Crop image, then Vertical 9:16. The video is then 1080 x 1920.
2. Choose Add frame to save the current look.
3. Change the settings or the crop, then add another frame. Repeat for as many as you like.
4. Set the seconds between each pair of frames, then press Play.
5. Choose Download MP4.

Turn on Loop to return to frame 1 at the end, so the video repeats without a jump. Play then repeats until you pause it.

Settings move gradually from one frame to the next, starting and stopping gently: dots change size and spacing, screens turn, colours blend and crops pan and zoom. Inks that are turned off shrink away. To change a frame, select it, adjust the settings and choose Update frame. To hold a look, add the same frame twice.

All frames use the same image. The first one sets the shape of the video, and crops with another shape are centred on the paper colour. Videos have 30 pictures a second and are up to 1920 pixels on the long edge. Fine dots need a lot of data, about 9 MB a second at 1920 x 1440. Frames are lost when the page is closed, and animation is not available on the command line.

## Command line

```sh
# One image
npm run halftone -- photo.jpg -o photo.svg --cell 10

# The right half, with more contrast
npm run halftone -- photo.jpg -o half.svg --crop 0.5,0,0.5,1 --contrast 0.3

# Three riso colours, then four colours found in the photo
npm run halftone -- photo.jpg -o riso.svg --palette "#0078bf,#ff48b0,#ffe800"
npm run halftone -- photo.jpg -o found.svg --palette 4

# Slightly misaligned inks, with another set of directions
npm run halftone -- photo.jpg -o print.svg --misalign 8 --shuffle 2

# A large PNG without paper
npm run halftone -- photo.jpg -o poster.png --width 5000 --transparent

# A folder, with an extra SVG for each ink
npm run halftone -- photos/ -o out/ --separate
```

| Option | What it does | Default |
| --- | --- | --- |
| `-o`, `--output` | Output file, or folder when the input is a folder | `<name>-halftone.svg` beside the image |
| `--format` | `svg`, `png` or `jpg` | from the output file name, or `svg` |
| `--width` | PNG or JPG width, in pixels | twice the image, up to 2400 on the long edge |
| `--transparent` | Leave out the paper in SVG and PNG | off |
| `--brightness` | Lighten or darken midtones, -1 to 1 | `0` |
| `--contrast` | Strengthen or flatten tones, -1 to 1 | `0` |
| `--crop` | Part to keep: left,top,width,height as fractions from 0 to 1 | whole image |
| `--cell` | Distance between dots, in pixels | `8` |
| `--scale` | Dot size multiplier | `1` |
| `--min-dot` | Leave out dots with a smaller radius, in pixels | `0.2` |
| `--black` | How much grey moves into black ink, 0 to 1 | `1` |
| `--palette` | Print with 2 to 6 hex colours instead of CMYK, or give a number to find that many in each image | CMYK |
| `--misalign` | Print inks up to this many pixels out of place, except the darkest | `0` |
| `--shuffle` | Whole number that picks the directions for `--misalign` | `0` |
| `--angles` | Dot angles for C,M,Y,K, or one for each palette ink | `15,75,0,45` |
| `--colors` | Hex colours for C,M,Y,K | `#00aeef,#ec008c,#fff200,#1a1a1a` |
| `--inks` | Inks to use, such as `cyan,black` | all |
| `--paper` | Paper colour | `#ffffff` |
| `--max-size` | Shrink the long edge to this many pixels first | `1600` |
| `--separate` | Also write one file per ink, without paper except in JPG | off |
| `--force` | Overwrite existing files | off |

Put quotes around hex colours, because `#` starts a comment in some shells. Join values that start with a minus sign using `=`, as in `--brightness=-0.2`.

Large PNG and JPG files take longer on the command line than in the browser: a few seconds at 4,000 pixels wide, and up to a minute or so at 10,000.

## Working with the SVG

Each ink is one group, named `cyan`, `magenta`, `yellow` and `black`, or `ink-1`, `ink-2` and so on for your own colours, above a `paper` rectangle. The inks mix using the `multiply` blend mode.

Output has been checked in Chrome and librsvg. It has not been tested in Illustrator, Figma or Inkscape. If the top ink hides the others there, set each ink layer to Multiply.

Small dot spacing makes large files. The 960 x 720 sample has about 30,000 dots and takes 1.8 MB.

## How it works

1. **Adjust:** the image is cropped, then its brightness and contrast are changed.
2. **Separate:** each pixel is converted to linear light and split into cyan, magenta, yellow and black coverage. With your own inks, it is matched to the mix that looks closest.
3. **Screen:** each ink gets its own rotated grid. Every cell is averaged and becomes one dot sized to cover that share of the cell. With misalignment, the ink then moves as a whole.
4. **Export:** dots are written as one path per ink.

Colour separation is made for artwork. It does not use ICC profiles, so do not rely on it to predict colours on a printing press.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up and what to check. Only the owner can merge into `main`.

## License

[MIT](LICENSE)
