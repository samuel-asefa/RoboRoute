# RoboRoute

**Plan VEX V5 autonomous and skills routes on a 3D field.** Draw the route, watch a simulated robot drive it, fix what it hits, and copy the code for LemLib, EZ-Template or JAR-Template.

### [Open RoboRoute](https://roboroute.vercel.app)

Free, in your browser, with no account.

<a href="https://roboroute.vercel.app/app/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/planner-dark.webp">
    <img src="assets/readme/planner-light.webp" alt="The RoboRoute planner with an example route on the VEX Override field" width="1600">
  </picture>
</a>

[Auton guide](https://roboroute.vercel.app/guide/) · [Field coordinates](https://roboroute.vercel.app/override/) · [Releases](https://github.com/samuel-asefa/RoboRoute/releases) · [Report a problem](https://github.com/samuel-asefa/RoboRoute/issues)

## Contents

- [What it does](#what-it-does)
- [Code export](#code-export)
- [Fields](#fields)
- [Set up your robot](#set-up-your-robot)
- [How the simulation works](#how-the-simulation-works)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Development](#development)
- [Credits](#credits)

## What it does

**Plan the route.** Click the field to add a step, and drag as you click to set the heading. You can use straight drives, drives to a pose, Bézier curves, turns, swings, waits and mechanisms, and run a mechanism while the robot is still moving. Mirror a finished route or move it to the other alliance.

**Check it before the match.** RoboRoute warns you about walls, goals, the autonomous line, an illegal start and the time limit. For Override it also counts points and tracks the three autonomous win point tasks.

**Draw on the field.** Add arrows, boxes, labels and freehand notes. Drag them into place, or type the exact position, size and color.

**Plan with your partner.** Play two routes on the same field and see if the robots touch.

**Compare it with the real run.** Load an odometry log from your robot. The app draws it over the plan and shows where the robot left the path, by how much, and at what second.

**Share it.** A link holds the whole route. You can also export a file, save a picture, or print a page for your engineering notebook.

**Use it at an event.** After the first visit, the planner opens without internet.

## Code export

![Generated LemLib code beside the 3D field](assets/readme/code.webp)

| Library | Works in | Curves become | Guide |
| --- | --- | --- | --- |
| [LemLib](https://github.com/LemLib/LemLib) | PROS | `follow` with path files | [LemLib planner](https://roboroute.vercel.app/lemlib/) |
| [EZ-Template](https://github.com/EZ-Robotics/EZ-Template) | PROS | a `pid_odom_set` point list | [EZ-Template planner](https://roboroute.vercel.app/ez-template/) |
| [JAR-Template](https://github.com/JacksonAreaRobotics/JAR-Template) | VEXcode | a row of `drive_to_point` calls | [JAR-Template planner](https://roboroute.vercel.app/jar-template/) |

For your own library, download the simulated path as a CSV file with time, position, heading and speed.

## Fields

| Game | Season | Layouts | Points | Coordinates |
| --- | --- | --- | --- | --- |
| Override | 2026–27 | Match, Skills | Yes | [Override field](https://roboroute.vercel.app/override/) |
| Push Back | 2025–26 | Match, Skills | No | [Push Back field](https://roboroute.vercel.app/push-back/) |
| High Stakes | 2024–25 | Match, Skills | No | [High Stakes field](https://roboroute.vercel.app/high-stakes/) |
| Over Under | 2023–24 | Match, Skills | No | [Over Under field](https://roboroute.vercel.app/over-under/) |

Time, wall and collision checks work on every field. There is also an empty field, and you can use a picture of your own.

Override follows game manual version 2.2. On the older fields, the height of some 3D parts is approximate.

**Units.** Inches, with zero at the center of the field. X grows to the right and Y grows away from the audience. Zero degrees points along positive Y and clockwise is positive, the same as LemLib.

## Set up your robot

The time you see is only useful if the robot in the app matches yours. In the Robot tab, enter:

1. Width, length, height and weight.
2. Motors, cartridge, gear teeth, wheel size and track width.
3. The PID gains and exit conditions from your code.
4. The code that runs each mechanism. It goes straight into the export.

Then plan a short route, run it on a field, and load the log to see how close it was.

## How the simulation works

RoboRoute runs LemLib's motion algorithms every 10 ms against a model of your drivetrain: motor torque and speed, gearing, weight, tire grip and voltage limits. That is why the robot overshoots, slows down for turns and takes time to settle.

It is still a model. It does not know about a worn wheel, a low battery or contact with another robot. EZ-Template and JAR-Template settle a little differently from LemLib, so leave a second to spare. Test every route on a real field, and check the [current game manual](https://manuals.vex.com/v5/override/) before an event.

## Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `Space` | Play or pause | `V` | Select |
| `[` `]` | Previous or next step | `A` | Drive |
| `1` to `4` | 3D, top, follow and driver view | `C` | Curve |
| `E` | Get code | `T` | Face a point |
| `F` | Swap alliance | `M` | Measure |
| `Ctrl` or `⌘` + `K` | Search all commands | `D` | Draw |

Press `?` in the app for the full list.

## Development

RoboRoute is plain HTML, CSS and JavaScript modules. There is nothing to install.

```sh
git clone https://github.com/samuel-asefa/RoboRoute.git
cd RoboRoute
npm start        # http://localhost:8080
```

| Command | What it does |
| --- | --- |
| `npm start` | Serves the site. Needs Python 3. |
| `npm test` | Runs the tests. Needs Node 22 or newer. |
| `npm run build` | Writes the guide pages, search tags and sitemap again. |

```
index.html             front page
app/                   the planner
  js/core/             fields, routes, simulation, checks and code output
  js/scene/            the 3D field, robot and path
  js/ui/               panels, timeline, code and dialogs
  sw.js                offline support
guide/ lemlib/ …       guide pages, written by tools/build-site.mjs
tests/                 tests for the core and the website
vercel.json            hosting settings
```

`app/js/core` does not touch the browser, so it runs in Node and holds everything the tests cover.

**Adding a game.** Add its field to `app/js/core/fields.js` and its 3D parts to `app/js/scene/field3d.js`.

**Changing a field, the code output or the version.** Run `npm run build` and commit the result. The tests fail if a page is out of date or a file is missing from the offline list.

**Releasing.** Set the version in `app/js/version.js`, `package.json` and `app/sw.js`, add it to [CHANGELOG.md](CHANGELOG.md), then run `npm run build` and `npm test`.

Found a wrong coordinate or a rule that changed? [Open an issue](https://github.com/samuel-asefa/RoboRoute/issues) with the field, the position and where you measured it.

## Credits

Made by [Samuel Asefa](https://github.com/samuel-asefa) for VEX teams.

3D by [three.js](https://threejs.org). The fonts are Gabarito, Figtree and JetBrains Mono. Their licenses are in `app/vendor` and `app/fonts`.

RoboRoute is not affiliated with VEX Robotics or the REC Foundation.
