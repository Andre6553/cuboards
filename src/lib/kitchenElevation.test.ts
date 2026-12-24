import { describe, expect, it } from 'vitest';
import type { InstallCountertop, Job, Unit } from '../types';
import {
  buildKitchenAiPrompt,
  buildKitchenScene,
  kitchenAiPromptView,
  preferredFrontYawDeg,
} from './kitchenScene';

function floorUnit(partial: Partial<Unit> & Pick<Unit, 'id'>): Unit {
  return {
    name: partial.name ?? partial.id,
    type: 'kitchen_base',
    width: 600,
    height: 720,
    depth: 560,
    unitQty: 1,
    carcass: { mountType: 'floor', shelfQty: 1 },
    doors: [],
    drawers: [],
    plinth: {
      kickplateType: 'wood',
      kickplateHeight: 120,
      kickplateCoverage: 'front',
      kickplateSide: 'left',
      kickplateMaterialId: '',
      feetPerUnit: 4,
      feetRequired: true,
    },
    installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
    ...partial,
  } as Unit;
}

function jobStub(units: Unit[]): Job {
  return {
    units,
    materials: [{ id: 'm', name: 'White melamine', colour: 'White', pricePerSheet: 0, hasGrain: false, edgingMaterialId: '' }],
    settings: { defaultHandleId: undefined },
    countertopCatalog: {
      wooden: [{ id: 'p', lengthMm: 3600, widthMm: 600, price: 0, typeLabel: 'crystal Laminated top' }],
      granite: [],
    },
  } as unknown as Job;
}

describe('kitchen 3D scene', () => {
  it('adds door leaves, handles, kickplate, and a top', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      doors: [
        {
          id: 'd1',
          qty: 2,
          materialId: 'm',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 750,
          openingHeight: 720,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
        },
      ],
    });
    const top: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: ['kas'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 0,
      backOverhangMm: 40,
      xMm: 0,
      yMm: -40,
      rotationDeg: 0,
      lengthMm: 750,
      depthMm: 600,
    };
    const scene = buildKitchenScene({
      units: [unit],
      tops: [top],
      walls: [],
      job: jobStub([unit]),
    });
    expect(scene.boxes.filter((b) => b.kind === 'door')).toHaveLength(2);
    expect(scene.boxes.filter((b) => b.kind === 'handle').length).toBeGreaterThanOrEqual(2);
    expect(scene.boxes.some((b) => b.kind === 'kick')).toBe(true);
    expect(scene.boxes.some((b) => b.kind === 'top')).toBe(true);
  });

  it('stacks drawer fronts when a drawer row qty is more than 1', () => {
    const unit = floorUnit({
      id: 'laai',
      drawers: [
        {
          id: 'dr1',
          qty: 3,
          frontQty: 1,
          boxMaterialId: 'm',
          frontMaterialId: 'm',
          bottomType: 'masonite',
          boxHeight: 120,
          runner: { type: 'preset', presetId: 'blum-tandem' },
          openingWidth: 600,
          openingHeight: 720,
          gaps: { left: 2, right: 2, top: 2, bottom: 2, between: 2 },
          frontEdgingPattern: '2_long_2_short',
          frontEdgingMaterialId: '',
        },
      ],
    });
    const scene = buildKitchenScene({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
    });
    expect(scene.boxes.filter((b) => b.kind === 'drawer')).toHaveLength(3);
  });

  it('looks from +Y when cupboard fronts face the bottom of the plan', () => {
    const unit = floorUnit({ id: 'kas' });
    expect(Math.abs(preferredFrontYawDeg([unit]))).toBeCloseTo(180, 5);
  });
});

describe('kitchen AI prompt', () => {
  it('lists sizes, door count, drawers, handles, kickplate, and tops', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      height: 720,
      depth: 550,
      doors: [
        {
          id: 'd1',
          qty: 2,
          materialId: 'm',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 750,
          openingHeight: 400,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
          handleCount: 1,
        },
      ],
      drawers: [
        {
          id: 'dr1',
          qty: 1,
          frontQty: 1,
          boxMaterialId: 'm',
          frontMaterialId: 'm',
          bottomType: 'masonite',
          boxHeight: 120,
          runner: { type: 'preset', presetId: 'blum-tandem' },
          openingWidth: 750,
          openingHeight: 320,
          gaps: { left: 2, right: 2, top: 2, bottom: 2, between: 2 },
          frontEdgingPattern: '2_long_2_short',
          frontEdgingMaterialId: '',
        },
      ],
    });
    const top: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: ['kas'],
      leftOverhangMm: -3,
      rightOverhangMm: -3,
      frontOverhangMm: 0,
      backOverhangMm: 50,
      xMm: 0,
      yMm: -50,
      rotationDeg: 0,
      lengthMm: 744,
      depthMm: 600,
    };
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [top],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Front left',
    });
    expect(prompt).toContain('750 mm wide × 720 mm high × 550 mm deep');
    expect(prompt).toContain('2 door leaves');
    expect(prompt).toContain('Door left leaf:');
    expect(prompt).toContain('Door right leaf:');
    expect(prompt).toContain('DRAWERS AND DOORS — CRITICAL');
    expect(prompt).toContain('DOOR RULE for');
    expect(prompt).toContain('must be SYMMETRIC');
    expect(prompt).toContain('Drawers on "750 kas"');
    expect(prompt).toContain('mm high');
    expect(prompt).toContain('Draw exactly');
    expect(prompt).toContain('handle');
    expect(prompt).toContain('Kickplate:');
    expect(prompt).toContain('120 mm');
    expect(prompt).toContain('Kickplate sides: front only. No kickplate on the left side or the right side.');
    expect(prompt).toContain('Worktop on this cupboard: yes');
    expect(prompt).toContain('744 mm long along the run × 600 mm deep from front to back');
    expect(prompt).toContain('cupboard depth 550 mm, top depth 600 mm');
    expect(prompt).toContain('Top depth = cupboard depth 550 + front overhang 0 + back overhang 50 = 600 mm');
    expect(prompt).toContain('LEFT end: the top stops 3 mm SHORT of 750 kas');
    expect(prompt).toContain('RIGHT end: the top stops 3 mm SHORT of 750 kas');
    expect(prompt).toContain('crystal Laminated top');
    expect(prompt).toContain('NO ROOM WALLS were drawn');
    expect(prompt).toContain('Do not generate any walls');
    expect(prompt).toContain('ASK FIRST, THEN GENERATE');
    expect(prompt).toContain('TEXTURE UPLOADS');
    expect(prompt).toContain('Ask the user to upload texture photos, then wait');
    expect(prompt).toContain('BOARD TEXTURE:');
    expect(prompt).toContain('TOPS TEXTURE:');
    expect(prompt).toContain('White melamine (White)');
    expect(prompt).toContain('This board has NO grain');
    expect(prompt).toContain('Wooden laminated top: grain runs along the LENGTH of the run');
    expect(prompt).toContain('First ask the user to upload the board texture and tops texture photos');
    expect(prompt).toContain('Ask the user: What colour must the kickplate be?');
    expect(prompt).toContain('Colour: as answered by the user');
    expect(prompt).toContain('landscape A4: 297 mm wide × 210 mm high');
    expect(prompt).toContain('3508 × 2480 pixels');
    expect(prompt).toContain('Fillers: none.');
  });

  it('gives side fillers the same texture as the doors, not the white carcass', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      depth: 550,
      doors: [
        {
          id: 'd1',
          qty: 2,
          materialId: 'oak',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 750,
          openingHeight: 720,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
        },
      ],
      carcass: {
        mountType: 'floor',
        shelfQty: 1,
        leftMaterialId: 'm',
        bottomMaterialId: 'm',
        fillerMaterialId: 'm',
      },
      installLayout: {
        xMm: 0,
        yMm: 0,
        rotationDeg: 0,
        installOrder: 1,
        leftFillerMm: 30,
        rightFillerMm: 30,
      },
    });
    const job = {
      ...jobStub([unit]),
      materials: [
        { id: 'm', name: 'White melamine', colour: 'White', pricePerSheet: 0, hasGrain: false, edgingMaterialId: '' },
        { id: 'oak', name: 'Esperanza', colour: 'Esperanza', pricePerSheet: 0, hasGrain: true, edgingMaterialId: '' },
      ],
    } as unknown as Job;
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job,
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Left filler 30 mm wide × 720 mm high: finished strip beside the doors, same texture as the doors (Esperanza (Esperanza))');
    expect(prompt).toContain('Right filler 30 mm wide × 720 mm high: finished strip beside the doors, same texture as the doors (Esperanza (Esperanza))');
    expect(prompt).toContain('The filler is only the height of the cupboard (720 mm)');
    expect(prompt).toContain('Do not extend the filler down into the kickplate area');
    expect(prompt).toContain('The 120 mm kickplate runs underneath the filler');
    expect(prompt).toContain('Grain top to bottom, same as the doors');
    expect(prompt).toContain('Esperanza (Esperanza) — used on doors, fillers');
    expect(prompt).toContain('White melamine (White) — used on carcass, visible sides');
    expect(prompt).not.toContain('White melamine (White) — used on carcass, visible sides, fillers');
    expect(prompt).toContain('Fillers must use the same texture as the doors');
  });

  it('puts the single blind-corner door on the right side and leaves the left side blank', () => {
    const beside = floorUnit({
      id: 'back',
      name: '750 kas',
      width: 750,
      depth: 550,
      installLayout: { xMm: 2398, yMm: 366, rotationDeg: 0, installOrder: 4 },
    });
    const blind = floorUnit({
      id: 'blind',
      name: 'Blind corner unit',
      width: 1100,
      height: 780,
      depth: 550,
      doors: [
        {
          id: 'd1',
          qty: 1,
          materialId: 'oak',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 1100,
          openingHeight: 780,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
        },
      ],
      installLayout: { xMm: 3178, yMm: 366, rotationDeg: 90, installOrder: 3 },
    });
    const job = {
      ...jobStub([beside, blind]),
      materials: [
        { id: 'm', name: 'White melamine', colour: 'White', pricePerSheet: 0, hasGrain: false, edgingMaterialId: '' },
        { id: 'oak', name: 'Esperanza', colour: 'Esperanza', pricePerSheet: 0, hasGrain: true, edgingMaterialId: '' },
      ],
    } as unknown as Job;
    const prompt = buildKitchenAiPrompt({
      units: [beside, blind],
      tops: [],
      walls: [],
      job,
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('ONE door only, on the RIGHT side of the cupboard as you face the front');
    expect(prompt).toContain('The LEFT side of the front is a closed blank panel');
    expect(prompt).toContain('Do not put one door across the full 1100 mm width');
    expect(prompt).toContain('Door on the right: about 550 mm wide. Blank panel on the left: about 550 mm wide.');
  });

  it('states which sides each kickplate covers, as you face the doors', () => {
    const frontOnly = floorUnit({
      id: 'front',
      name: '750 kas',
      installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
    });
    const leftReturn = floorUnit({
      id: 'left',
      name: '800 visable side',
      width: 800,
      depth: 550,
      installLayout: { xMm: 0, yMm: 800, rotationDeg: 90, installOrder: 2 },
      plinth: {
        kickplateType: 'plastic',
        kickplateHeight: 100,
        kickplateCoverage: 'front-one-side',
        kickplateSide: 'left',
        kickplateMaterialId: '',
        feetPerUnit: 4,
        feetRequired: true,
      },
    });
    const rightReturn = floorUnit({
      id: 'right',
      name: '1000 kas',
      width: 1000,
      depth: 500,
      installLayout: { xMm: 900, yMm: 0, rotationDeg: 270, installOrder: 3 },
      plinth: {
        kickplateType: 'plastic',
        kickplateHeight: 100,
        kickplateCoverage: 'front-one-side',
        kickplateSide: 'right',
        kickplateMaterialId: '',
        feetPerUnit: 4,
        feetRequired: true,
      },
    });
    const bothSides = floorUnit({
      id: 'both',
      name: 'End kas',
      installLayout: { xMm: 0, yMm: 1600, rotationDeg: 0, installOrder: 4 },
      plinth: {
        kickplateType: 'wood',
        kickplateHeight: 120,
        kickplateCoverage: 'front-both-sides',
        kickplateSide: 'left',
        kickplateMaterialId: '',
        feetPerUnit: 4,
        feetRequired: true,
      },
    });
    const units = [frontOnly, leftReturn, rightReturn, bothSides];
    const prompt = buildKitchenAiPrompt({
      units,
      tops: [],
      walls: [],
      job: jobStub(units),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Left and right kickplate sides are as you face that cupboard\'s doors.');
    expect(prompt).toContain('Kickplate sides: front only. No kickplate on the left side or the right side.');
    expect(prompt).toContain(
      'Kickplate sides: front and the LEFT side as you face the doors. The left side is the bottom edge on the plan. Side return is 550 mm long. No kickplate on the RIGHT side.',
    );
    expect(prompt).toContain(
      'Kickplate sides: front and the RIGHT side as you face the doors. The right side is the bottom edge on the plan. Side return is 500 mm long. No kickplate on the LEFT side.',
    );
    expect(prompt).toContain(
      'Kickplate sides: front, and BOTH the left and right sides as you face the doors. Left side is the left edge on the plan. Right side is the right edge on the plan. Each side return is 560 mm long.',
    );
    expect(prompt).toContain('Put each kickplate only on the sides listed for that cupboard.');
  });

  it('requires symmetric equal door leaves when both are the same size', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      height: 780,
      doors: [
        {
          id: 'd1',
          qty: 2,
          materialId: 'm',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 750,
          openingHeight: 780,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
        },
      ],
    });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Door left leaf: 372 mm wide × 770 mm high.');
    expect(prompt).toContain('Door right leaf: 372 mm wide × 770 mm high.');
    expect(prompt).toContain('DOOR RULE for "750 kas"');
    expect(prompt).toContain('All 2 door leaves are the SAME size (372 mm wide × 770 mm high).');
    expect(prompt).toContain('Symmetric door checklist for this kitchen');
    expect(prompt).toContain('Never use graduated drawer styling unless that cupboard says heights differ');
  });

  it('lists equal drawer heights and the exact drawer count', () => {
    const unit = floorUnit({
      id: 'laai',
      name: '800 visable side',
      width: 800,
      height: 780,
      depth: 550,
      drawers: [
        {
          id: 'dr1',
          qty: 3,
          frontQty: 1,
          boxMaterialId: 'm',
          frontMaterialId: 'm',
          bottomType: 'masonite',
          boxHeight: 200,
          runner: { type: 'preset', presetId: 'blum-tandem' },
          openingWidth: 800,
          openingHeight: 780,
          gaps: { left: 2, right: 2, top: 2, bottom: 2, between: 2 },
          frontEdgingPattern: '2_long_2_short',
          frontEdgingMaterialId: '',
          gapToDoorMm: 2,
          sideClearance: 13,
          frontClearance: 0,
          backClearance: 25,
        },
      ],
    });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Drawers on "800 visable side": 3 drawer front(s) in total.');
    expect(prompt).toContain('Drawer 1 from the top on "800 visable side": 796 mm wide × 256 mm high.');
    expect(prompt).toContain('Drawer 2 from the top on "800 visable side": 796 mm wide × 256 mm high.');
    expect(prompt).toContain('Drawer 3 from the top on "800 visable side": 796 mm wide × 256 mm high.');
    expect(prompt).toContain('DRAWER RULE for "800 visable side"');
    expect(prompt).toContain('All 3 drawer fronts are the SAME height (256 mm each).');
    expect(prompt).toContain('WRONG for "800 visable side": graduated drawers');
    expect(prompt).toContain('Drawer checklist for this kitchen');
    expect(prompt).toContain('"800 visable side": draw exactly 3 drawer fronts');
    expect(prompt).toContain('Never use graduated drawer styling unless that cupboard says heights differ');
  });

  it('lists different drawer heights when the cupboard specs are not equal', () => {
    const unit = floorUnit({
      id: 'mixed',
      name: 'Mixed laai',
      width: 600,
      height: 720,
      customDrawerSizes: true,
      drawers: [
        {
          id: 'dr1',
          qty: 1,
          frontQty: 1,
          boxMaterialId: 'm',
          frontMaterialId: 'm',
          bottomType: 'masonite',
          boxHeight: 120,
          frontHeightMm: 140,
          runner: { type: 'preset', presetId: 'blum-tandem' },
          openingWidth: 600,
          openingHeight: 144,
          gaps: { left: 2, right: 2, top: 2, bottom: 2, between: 2 },
          frontEdgingPattern: '2_long_2_short',
          frontEdgingMaterialId: '',
          gapToDoorMm: 2,
          sideClearance: 13,
          frontClearance: 0,
          backClearance: 25,
        },
        {
          id: 'dr2',
          qty: 1,
          frontQty: 1,
          boxMaterialId: 'm',
          frontMaterialId: 'm',
          bottomType: 'masonite',
          boxHeight: 160,
          frontHeightMm: 200,
          runner: { type: 'preset', presetId: 'blum-tandem' },
          openingWidth: 600,
          openingHeight: 204,
          gaps: { left: 2, right: 2, top: 2, bottom: 2, between: 2 },
          frontEdgingPattern: '2_long_2_short',
          frontEdgingMaterialId: '',
          gapToDoorMm: 2,
          sideClearance: 13,
          frontClearance: 0,
          backClearance: 25,
        },
      ],
    });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Drawers on "Mixed laai": 2 drawer front(s) in total.');
    expect(prompt).toContain('Drawer 1 from the top on "Mixed laai": 596 mm wide × 140 mm high.');
    expect(prompt).toContain('Drawer 2 from the top on "Mixed laai": 596 mm wide × 200 mm high.');
    expect(prompt).toContain('Drawer heights on "Mixed laai" are NOT all the same.');
    expect(prompt).toContain('Draw exactly 2 drawers.');
  });

  it('does not ask for a kickplate colour when no kickplates are on the plan', () => {
    const unit = floorUnit({
      id: 'wall',
      name: 'Wall kas',
      type: 'wall',
      carcass: { mountType: 'wall', shelfQty: 1 },
      plinth: {
        kickplateType: 'none',
        kickplateHeight: 0,
        kickplateCoverage: 'front',
        kickplateSide: 'left',
        kickplateMaterialId: '',
        feetPerUnit: 0,
        feetRequired: false,
      },
    });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('No kickplates on this plan. Do not ask for a kickplate colour');
    expect(prompt).toContain('Kickplate: none.');
  });

  it('asks for grain top to bottom on grain boards and along the run on wooden tops', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      depth: 550,
      doors: [
        {
          id: 'd1',
          qty: 2,
          materialId: 'oak',
          edgingPattern: '2_long_2_short',
          edgingMaterialId: '',
          openingWidth: 750,
          openingHeight: 720,
          gaps: { left: 2, right: 2, top: 10, bottom: 0, between: 2 },
          hinge: 'overlay',
        },
      ],
      carcass: {
        mountType: 'floor',
        shelfQty: 1,
        leftMaterialId: 'oak',
        rightMaterialId: 'oak',
        bottomMaterialId: 'oak',
      },
      plinth: {
        kickplateType: 'wood',
        kickplateHeight: 120,
        kickplateCoverage: 'front',
        kickplateSide: 'left',
        kickplateMaterialId: 'oak',
        feetPerUnit: 4,
        feetRequired: true,
      },
    });
    const top: InstallCountertop = {
      id: 't1',
      productId: 'p',
      unitIds: ['kas'],
      leftOverhangMm: 0,
      rightOverhangMm: 0,
      frontOverhangMm: 40,
      backOverhangMm: 10,
      xMm: 0,
      yMm: -10,
      rotationDeg: 0,
      lengthMm: 750,
      depthMm: 600,
    };
    const job = {
      ...jobStub([unit]),
      materials: [
        {
          id: 'oak',
          name: 'Oak grain',
          colour: 'Oak',
          pricePerSheet: 0,
          hasGrain: true,
          edgingMaterialId: '',
        },
      ],
    } as unknown as Job;
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [top],
      walls: [],
      job,
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Oak grain (Oak)');
    expect(prompt).toContain('This board HAS grain');
    expect(prompt).toContain('grain runs TOP TO BOTTOM on the face');
    expect(prompt).toContain('2 door leaves in Oak grain (Oak), grain top to bottom');
    expect(prompt).toContain('Grain on visible sides: top to bottom');
    expect(prompt).toContain('Grain top to bottom on the kick face');
    expect(prompt).toContain('Wooden laminated top: grain runs along the LENGTH of the run');
  });

  it('writes frontal and 45 degree left/right camera views', () => {
    const unit = floorUnit({ id: 'kas', name: '750 kas' });
    const base = {
      units: [unit],
      tops: [] as [],
      walls: [] as [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
    };
    const front = buildKitchenAiPrompt({ ...base, angleLabel: kitchenAiPromptView('front').angleLabel });
    const right = buildKitchenAiPrompt({ ...base, angleLabel: kitchenAiPromptView('right45').angleLabel });
    const left = buildKitchenAiPrompt({ ...base, angleLabel: kitchenAiPromptView('left45').angleLabel });
    expect(front).toContain('CAMERA VIEW');
    expect(front).toContain('FRONTAL VIEW');
    expect(front).toContain('square-on to the cupboard fronts');
    expect(right).toContain('45° VIEW FROM THE RIGHT');
    expect(right).toContain('45 degrees to the RIGHT');
    expect(left).toContain('45° VIEW FROM THE LEFT');
    expect(left).toContain('45 degrees to the LEFT');
    expect(right).toContain('as you face the cupboard fronts');
    expect(left).toContain('as you face the cupboard fronts');
    expect(right).toContain('true 45 degree photograph from the RIGHT');
    expect(right).toContain('Do NOT move closer to fill the frame');
    expect(right).toContain('worktop front edge runs diagonally');
    expect(right).toContain('RIGHT-hand end of the run is closer');
    expect(left).toContain('true 45 degree photograph from the LEFT');
    expect(left).toContain('LEFT-hand end of the run is closer');
    expect(right).toContain('A closer frontal-looking crop is WRONG');
  });

  it('includes ultra-realistic photography guidance', () => {
    const unit = floorUnit({ id: 'kas', name: '750 kas' });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('IMAGE STYLE — ULTRA-REALISTIC PHOTOGRAPH');
    expect(prompt).toContain('not a 3D render');
    expect(prompt).toContain('One image only');
  });

  it('does not ask for a tops texture when no worktops are placed', () => {
    const unit = floorUnit({ id: 'kas', name: '750 kas' });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('no worktops on this plan, so do not ask for a tops photo');
    expect(prompt).toContain('No worktops placed. Do not ask for a tops texture');
  });

  it('lists only drawn walls and marks undrawn sides open', () => {
    const unit = floorUnit({
      id: 'kas',
      name: '750 kas',
      width: 750,
      depth: 550,
      installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
    });
    const prompt = buildKitchenAiPrompt({
      units: [unit],
      tops: [],
      walls: [
        {
          id: 'w1',
          x1Mm: -40,
          y1Mm: -80,
          x2Mm: 900,
          y2Mm: -80,
          thicknessMm: 110,
        },
      ],
      job: jobStub([unit]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('Generate EXACTLY 1 room wall');
    expect(prompt).toContain('from (-40, -80) mm to (900, -80) mm');
    expect(prompt).toContain('BEHIND the back of the cupboard run');
    expect(prompt).toContain('OPEN sides');
    expect(prompt).toContain('LEFT of the cupboard run');
    expect(prompt).toContain('RIGHT of the cupboard run');
    expect(prompt).toContain('Do not add extra walls');
  });

  it('describes left and right overhang as length past the end cupboard, not extra depth', () => {
    const left = floorUnit({
      id: 'a',
      name: '450 asblik kas',
      width: 450,
      depth: 500,
      installLayout: { xMm: 0, yMm: 0, rotationDeg: 0, installOrder: 1 },
    });
    const right = floorUnit({
      id: 'b',
      name: '1000 kas',
      width: 1000,
      depth: 500,
      installLayout: { xMm: 450, yMm: 0, rotationDeg: 0, installOrder: 2 },
    });
    const top: InstallCountertop = {
      id: 't2',
      productId: 'p',
      unitIds: ['a', 'b'],
      leftOverhangMm: 580,
      rightOverhangMm: 30,
      frontOverhangMm: 40,
      backOverhangMm: 60,
      xMm: -580,
      yMm: -60,
      rotationDeg: 0,
      lengthMm: 2060,
      depthMm: 600,
    };
    const prompt = buildKitchenAiPrompt({
      units: [left, right],
      tops: [top],
      walls: [],
      job: jobStub([left, right]),
      roomName: 'Kitchen',
      angleLabel: 'Inside',
    });
    expect(prompt).toContain('LEFT end: the top runs 580 mm PAST the end of 450 asblik kas, along the length of the run only');
    expect(prompt).toContain('RIGHT end: the top runs 30 mm PAST the end of 1000 kas, along the length of the run only');
    expect(prompt).toContain('This 580 mm is not extra depth past the doors');
    expect(prompt).toContain('Do not use the left or right overhang as extra depth');
  });
});
