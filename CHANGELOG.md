# Changelog

## 4.1.1 (2027-01-01)

### Fixed

- On the Push Back field, the clear goal tubes line up with the rest of the goal. They were turned 22.5 degrees to the side. Collision checks were not affected.

## 4.1.0 (2026-12-29)

### New

- Type exact numbers for drawings: start, end, length and direction for an arrow, or center, width and depth for a box. Simple sums such as `23.5*2` work too ([#6](https://github.com/samuel-asefa/RoboRoute/issues/6)).
- Type a color code such as `#F2C230`, and type the line thickness.
- Text labels on the field, with their own size and angle.
- Add an arrow, box or label by numbers, without a mouse.
- Move a selected drawing with the arrow keys, and duplicate it with `Ctrl` or `⌘` + `D`.

### Changed

- Arrows, boxes and labels follow the grid while you draw. Hold `Alt` to turn it off.
- Drawings stop at the field walls.
- The drawing color and sizes are remembered for your next visit.
- The welcome card closes when you start working.

### Fixed

- The black swatch is visible in dark mode.

## 4.0.0 (2026-12-29)

RoboRoute is rebuilt from the ground up, with a new home at [roboroute.vercel.app](https://roboroute.vercel.app).

### New

- A 3D field and robot, with top, follow and driver views.
- A drivetrain simulation that uses your motors, gearing, wheels, weight and PID gains, and runs LemLib's motion algorithms.
- Checks for walls, goals, the autonomous line, the starting position and the time limit.
- Points and autonomous win point tracking for Override.
- Code for EZ-Template and JAR-Template, next to LemLib.
- Bézier curves, swings, "face this point", and mechanisms that run while the robot moves.
- Alliance partner playback with collision warnings.
- Odometry logs drawn over the plan.
- Share links, pictures and a printable notebook page.
- Offline use after the first visit.
- Phone and tablet layouts, and a dark mode.
- Field coordinate pages, library pages and a guide to planning an auton.

### Changed

- The app moved from `/src/` to `/app/`. Old links still open it.
- Files exported from older versions can be imported, drawings included.

## Earlier versions

See the [releases page](https://github.com/samuel-asefa/RoboRoute/releases).
