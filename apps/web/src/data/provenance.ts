/**
 * Provenance for the bundled demo mesh. Keep this truthful: it records what was
 * taken, from where, under which licence, its exact bytes and every change made
 * when adapting it for the browser viewer.
 */

export interface DemoModelProvenance {
  title: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  sourceUrl: string;
  sourceCommit: string;
  author: string;
  license: string;
  licenseUrl: string;
  licenseNotice: string;
  attribution: string;
  components: string[];
  preprocessing: string[];
  limitations: string[];
}

export const demoModel: DemoModelProvenance = {
  title: 'Planetary gearbox demo mesh',
  fileName: 'planetary.glb',
  sizeBytes: 162700,
  sha256: 'b061358770f3ad87f64228f03236ac9deedb7e1ce24caddefecdfa2ce3212e81',
  sourceUrl:
    'https://github.com/earthtojake/text-to-cad/blob/4d42cb0bd9a61b46254bc8cf9bd9ae1f45c3295b/apps/docs/public/hero/planetary.glb',
  sourceCommit: '4d42cb0bd9a61b46254bc8cf9bd9ae1f45c3295b',
  author: 'Thompson Labs LLC',
  license: 'MIT',
  licenseUrl: 'https://opensource.org/license/mit',
  licenseNotice: 'apps/web/public/demo/planetary.LICENSE.txt',
  attribution: 'Planetary gearbox demo mesh © 2026 Thompson Labs LLC, MIT licence (text-to-cad).',
  components: [
    'Carrier plate',
    'Ring gear (60 internal teeth)',
    'Sun gear (24 teeth)',
    'Three planet gears (18 teeth each), independently addressable',
    'Three planet pins, independently addressable',
  ],
  preprocessing: [
    'Taken unmodified from the pinned upstream commit; no geometry was edited, retessellated or re-encoded.',
    'Served as a static asset at /demo/planetary.glb with its MIT notice alongside it.',
    'The file\'s two built-in animations (meshCycle, inspectExplode) are never started; node transforms stay at their rest values.',
  ],
  limitations: [
    'Demo mesh only: no STEP or DXF import, no CAD analysis, no measurements and no quotes exist.',
    'Explosion offsets are display-only directions authored in this build, not derived from mates or tolerances.',
  ],
};
