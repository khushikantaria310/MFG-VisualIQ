import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// GLB local units. The adapter's two concentric rims lie at x=.0265 and
// .0865, centered on y=.212. The volute's outer ring lies at x=.1339.
// All profiles below are illustrative, never manufacturing dimensions.
export const internals = [
  ['impeller', 'Impeller', 'pumpVolute', [.014, .285, .09]],
  ['seal', 'Mechanical seal', 'pumpVolute', [.179, .295, .087]],
  ['shaft', 'Shaft', 'adapterBracket', [-.114, .32, .09]],
  ['bearings', 'Bearings', 'adapterBracket', [-.087, .225, .09]],
  ['coupling', 'Coupling', 'adapterBracket', [-.146, .226, .09]],
] as const;

export function makeInternals() {
  const steel = new T.MeshStandardMaterial({ color: 0xc1cbd5, metalness: .78, roughness: .28 });
  const bronze = new T.MeshStandardMaterial({ color: 0xd99c4d, metalness: .64, roughness: .3 });
  const ceramic = new T.MeshStandardMaterial({ color: 0x343d47, metalness: .3, roughness: .44 });
  function part(id: typeof internals[number][0]) {
    const root = new T.Group();
    root.name = id;
    root.position.y = .212;
    function add(g: T.BufferGeometry, m = steel) {
      const mesh = new T.Mesh(g, m);
      mesh.name = id;
      root.add(mesh);
    }
    function ring(x: number, width: number, inner: number, outer: number, m = steel) {
      const lip = Math.min(.0008, width / 5, (outer - inner) / 4);
      const profile = [[inner, 0], [outer - lip, 0], [outer, lip], [outer, width - lip],
      [outer - lip, width], [inner, width], [inner, 0]].map(([r, h]) => new T.Vector2(r, h));
      add(new T.LatheGeometry(profile, 64).rotateZ(-Math.PI / 2).translate(x, 0, 0), m);
    }
    // Merge identical repeated features into one draw per finish.
    function repeat(n: number, geometry: T.BufferGeometry, m = steel) {
      const copies = Array.from({ length: n }, (_, i) => geometry.clone().rotateX(i * 2 * Math.PI / n));
      add(mergeGeometries(copies), m);
      copies.forEach(g => g.dispose());
      geometry.dispose();
    }
    switch (id) {
      case 'impeller': {
        ring(.123, .004, .009, .074, bronze);
        ring(.127, .023, .009, .018, bronze);
        const vane = new T.Shape();
        vane.moveTo(.017, 0);
        vane.bezierCurveTo(.034, 0, .054, .013, .053, .049);
        vane.lineTo(.049, .051);
        vane.bezierCurveTo(.049, .022, .034, .005, .017, .004);
        vane.closePath();
        repeat(8, new T.ExtrudeGeometry(vane, {
          depth: .017, bevelThickness: .0006,
          bevelSize: .0006, bevelSegments: 2
        }).rotateY(Math.PI / 2).translate(.127, 0, 0), bronze);
        break;
      }
      case 'shaft':
        ring(.018, .132, 0, .009);
        ring(.046, .04, .009, .012);
        ring(.086, .005, .009, .015);
        break;
      case 'bearings':
        for (const x of [.051, .071]) {
          ring(x, .012, .012, .016);
          ring(x, .012, .026, .031);
          repeat(12, new T.SphereGeometry(.005, 16, 12).translate(x + .006, .021, 0), bronze);
        }
        break;
      case 'coupling':
        ring(.021, .01, .009, .026);
        ring(.031, .006, .009, .027, ceramic);
        ring(.037, .009, .009, .026);
        repeat(6, new T.CylinderGeometry(.003, .003, .027, 6).rotateZ(Math.PI / 2).translate(.0335, .021, 0), bronze);
        break;
      case 'seal':
        ring(.092, .009, .009, .019, ceramic);
        ring(.101, .004, .009, .024, bronze);
        ring(.105, .006, .009, .022);
        for (let i = 0; i < 4; i++) ring(.111 + i * .003, .0028, .009, .015, i % 2 ? steel : ceramic);
    }
    root.updateMatrixWorld(true);
    return root;
  }
  return internals.map(([id]) => part(id));
}
