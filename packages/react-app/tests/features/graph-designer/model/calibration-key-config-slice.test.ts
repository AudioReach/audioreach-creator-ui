import {createCalibrationKeyConfigSlice} from '~features/graph-designer/model/calibration-key-config-slice';

jest.mock('~entities/key-definitions', () => ({
  getAllKeyDefinitions: jest.fn(),
}));
jest.mock('~entities/spf-module-data', () => ({
  createCkvParameters: jest.fn(),
  createCkvs: jest.fn(),
  deleteCkvs: jest.fn(),
}));
jest.mock('~shared/controls/global-toaster', () => ({
  showToast: jest.fn(),
}));
jest.mock('~shared/lib/logger', () => ({
  logger: {error: jest.fn(), info: jest.fn(), warn: jest.fn()},
}));

import {
  createCkvParameters,
  createCkvs,
  deleteCkvs,
  type ParamInfo,
} from '~entities/spf-module-data';
import {showToast} from '~shared/controls/global-toaster';

function makeHarness(overrides: Record<string, unknown> = {}) {
  let state: Record<string, unknown> = {
    calibrationKeys: {},
    graphData: {moduleInstances: {'mod-1': {ckvs: [], systemId: 'mod-1'}}},
    ...overrides,
    updateModuleCkvsLocal: jest.fn((id, ckvs) => {
      state = {
        ...state,
        graphData: {
          moduleInstances: {
            ...(state.graphData as {moduleInstances: object}).moduleInstances,
            [id]: {ckvs, systemId: id},
          },
        },
      };
    }),
  };
  const set = (partial: object) => {
    state = {...state, ...partial};
  };
  const get = () => ({...state, ...slice}) as never;
  const slice = createCalibrationKeyConfigSlice(set, get, 'project-1');
  Object.assign(state, slice);
  return {get, slice};
}

describe('createCalibrationKeyConfigSlice', () => {
  it('starts with no available calibration keys', () => {
    const {slice} = makeHarness();
    expect(slice.calibrationKeys).toEqual({});
  });

  it('resetCalibrationKeyConfiguration clears calibrationKeys', () => {
    const {get, slice} = makeHarness();
    slice.resetCalibrationKeyConfiguration();
    expect(get().calibrationKeys).toEqual({});
  });

  it('updateConfiguredCkvs writes through updateModuleCkvsLocal', () => {
    const {get, slice} = makeHarness();
    slice.updateConfiguredCkvs('mod-1', []);
    expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', []);
  });

  it('updateConfiguredCkvs preserves existing parameter info by default', () => {
    const graphKey = {id: 1, name: 'Device', systemId: 'key-1', values: []};
    const realParam = {
      description: 'Gain control',
      name: 'Gain',
      naturalId: 100,
      systemId: 'p-100',
    };
    const {get, slice} = makeHarness({
      calibrationKeys: {Device: graphKey},
      graphData: {
        moduleInstances: {
          'mod-1': {
            ckvs: [
              {
                keyValuePairs: [
                  {
                    key: {name: 'Device', naturalId: 1, systemId: 'key-1'},
                    value: {name: 'Speaker', naturalId: 10, systemId: 'val-10'},
                  },
                ],
                supportedParameters: [realParam],
                systemId: 'ckv-1',
              },
            ],
            systemId: 'mod-1',
          },
        },
      },
    });

    slice.updateConfiguredCkvs('mod-1', [
      {
        keyValuePairs: [
          {key: graphKey, value: {id: 10, name: 'Speaker', systemId: 'val-10'}},
        ],
        pidConfig: [100],
        systemId: 'ckv-1',
      },
    ]);

    expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
      expect.objectContaining({supportedParameters: [realParam]}),
    ]);
  });

  it('updateConfiguredCkvs uses an explicit paramInfoByNaturalId over the default', () => {
    const graphKey = {id: 1, name: 'Device', systemId: 'key-1', values: []};
    const staleParam = {
      description: 'stale',
      name: 'stale-name',
      naturalId: 100,
      systemId: 'p-100',
    };
    const freshParam = {
      description: 'Gain control',
      name: 'Gain',
      naturalId: 100,
      systemId: 'p-100',
    };
    const {get, slice} = makeHarness({
      calibrationKeys: {Device: graphKey},
      graphData: {
        moduleInstances: {
          'mod-1': {
            ckvs: [
              {
                keyValuePairs: [],
                supportedParameters: [staleParam],
                systemId: 'ckv-1',
              },
            ],
            systemId: 'mod-1',
          },
        },
      },
    });

    slice.updateConfiguredCkvs(
      'mod-1',
      [{keyValuePairs: [], pidConfig: [100], systemId: 'ckv-1'}],
      {100: freshParam},
    );

    expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
      expect.objectContaining({supportedParameters: [freshParam]}),
    ]);
  });

  describe('addCkvs', () => {
    const graphKey = {id: 1, name: 'Device', systemId: 'key-1', values: []};
    const responseParam: ParamInfo = {
      description: 'Gain control',
      name: 'Gain',
      naturalId: 100,
      systemId: 'p-100',
    };

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('does not call createCkvParameters and derives supportedParameters from the createCkvs response', async () => {
      (createCkvs as jest.Mock).mockResolvedValue({
        data: {
          addedCkvs: [
            {
              keyValuePairs: [
                {
                  key: {name: 'Device', naturalId: 1, systemId: 'key-1'},
                  value: {name: 'Speaker', naturalId: 10, systemId: 'val-10'},
                },
              ],
              supportedParameters: [responseParam],
              systemId: 'ckv-1',
            },
          ],
        },
      });
      const {get, slice} = makeHarness({
        calibrationKeys: {Device: graphKey},
      });

      const result = await slice.addCkvs('mod-1', [['val-10']]);

      expect(result).toBe(true);
      expect(createCkvParameters).not.toHaveBeenCalled();
      expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
        expect.objectContaining({supportedParameters: [responseParam]}),
      ]);
    });

    it('drops the zero-placeholder CKV named in removedZeroCkvSystemId from local state', async () => {
      (createCkvs as jest.Mock).mockResolvedValue({
        data: {
          addedCkvs: [
            {
              keyValuePairs: [
                {
                  key: {name: 'Device', naturalId: 1, systemId: 'key-1'},
                  value: {name: 'Speaker', naturalId: 10, systemId: 'val-10'},
                },
              ],
              supportedParameters: [responseParam],
              systemId: 'ckv-1',
            },
          ],
          removedZeroCkvSystemId: 'ckv-zero',
        },
      });
      const {get, slice} = makeHarness({
        calibrationKeys: {Device: graphKey},
        graphData: {
          moduleInstances: {
            'mod-1': {
              ckvs: [
                {
                  keyValuePairs: [],
                  supportedParameters: [],
                  systemId: 'ckv-zero',
                },
              ],
              systemId: 'mod-1',
            },
          },
        },
      });

      const result = await slice.addCkvs('mod-1', [['val-10']]);

      expect(result).toBe(true);
      const [, writtenCkvs] = (get().updateModuleCkvsLocal as jest.Mock).mock
        .calls[0] as [string, Array<{systemId: string}>];
      expect(writtenCkvs.some((ckv) => ckv.systemId === 'ckv-zero')).toBe(
        false,
      );
    });

    it('returns false and shows a toast when createCkvs has blocking issues', async () => {
      (createCkvs as jest.Mock).mockResolvedValue({
        issues: [{code: 'ERR', message: 'boom', severity: 'ERROR'}],
      });
      const {slice} = makeHarness();

      const result = await slice.addCkvs('mod-1', [['val-10']]);

      expect(result).toBe(false);
      expect(showToast).toHaveBeenCalledWith('boom', 'danger');
    });
  });

  describe('deleteCkvs', () => {
    const graphKey = {id: 1, name: 'Device', systemId: 'key-1', values: []};
    const existingParam: ParamInfo = {
      description: 'Gain control',
      name: 'Gain',
      naturalId: 100,
      systemId: 'p-100',
    };

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('removes the deleted CKVs named in removedCkvSystemIds from local state', async () => {
      (deleteCkvs as jest.Mock).mockResolvedValue({
        data: {addedCkvs: [], removedCkvSystemIds: ['ckv-1']},
      });
      const {get, slice} = makeHarness({
        calibrationKeys: {Device: graphKey},
        graphData: {
          moduleInstances: {
            'mod-1': {
              ckvs: [
                {
                  keyValuePairs: [],
                  supportedParameters: [existingParam],
                  systemId: 'ckv-1',
                },
                {
                  keyValuePairs: [],
                  supportedParameters: [existingParam],
                  systemId: 'ckv-2',
                },
              ],
              systemId: 'mod-1',
            },
          },
        },
      });

      const result = await slice.deleteCkvs('mod-1', ['ckv-1']);

      expect(result).toBe(true);
      expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
        expect.objectContaining({systemId: 'ckv-2'}),
      ]);
    });

    it('adds back the zero-placeholder CKV from addedCkvs when the last CKV is deleted', async () => {
      const zeroParam: ParamInfo = {
        description: '',
        name: 'Zero',
        naturalId: 999,
        systemId: 'p-zero',
      };
      (deleteCkvs as jest.Mock).mockResolvedValue({
        data: {
          addedCkvs: [
            {
              keyValuePairs: [],
              supportedParameters: [zeroParam],
              systemId: 'ckv-zero',
            },
          ],
          removedCkvSystemIds: ['ckv-1'],
        },
      });
      const {get, slice} = makeHarness({
        calibrationKeys: {Device: graphKey},
        graphData: {
          moduleInstances: {
            'mod-1': {
              ckvs: [
                {
                  keyValuePairs: [],
                  supportedParameters: [existingParam],
                  systemId: 'ckv-1',
                },
              ],
              systemId: 'mod-1',
            },
          },
        },
      });

      const result = await slice.deleteCkvs('mod-1', ['ckv-1']);

      expect(result).toBe(true);
      expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
        expect.objectContaining({
          supportedParameters: [zeroParam],
          systemId: 'ckv-zero',
        }),
      ]);
    });

    it('returns false and shows a toast when deleteCkvs has blocking issues', async () => {
      (deleteCkvs as jest.Mock).mockResolvedValue({
        issues: [{code: 'ERR', message: 'boom', severity: 'ERROR'}],
      });
      const {get, slice} = makeHarness();

      const result = await slice.deleteCkvs('mod-1', ['ckv-1']);

      expect(result).toBe(false);
      expect(get().updateModuleCkvsLocal).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith('boom', 'danger');
    });
  });

  describe('updateCkvParametersOnly', () => {
    const graphKey = {id: 1, name: 'Device', systemId: 'key-1', values: []};
    const staleParam: ParamInfo = {
      description: 'stale',
      name: 'stale-name',
      naturalId: 100,
      systemId: 'p-100',
    };
    const freshParam: ParamInfo = {
      description: 'Gain control',
      name: 'Gain',
      naturalId: 200,
      systemId: 'p-200',
    };

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('derives pidConfig and supportedParameters from the given parameters, not the API response', async () => {
      (createCkvParameters as jest.Mock).mockResolvedValue({
        data: {affectedCkvSystemIds: ['ckv-1']},
      });
      const {get, slice} = makeHarness({
        calibrationKeys: {Device: graphKey},
        graphData: {
          moduleInstances: {
            'mod-1': {
              ckvs: [
                {
                  keyValuePairs: [],
                  supportedParameters: [staleParam],
                  systemId: 'ckv-1',
                },
              ],
              systemId: 'mod-1',
            },
          },
        },
      });

      const result = await slice.updateCkvParametersOnly('mod-1', [freshParam]);

      expect(result).toBe(true);
      expect(createCkvParameters).toHaveBeenCalledWith('project-1', 'mod-1', {
        parameterSystemIds: ['p-200'],
      });
      expect(get().updateModuleCkvsLocal).toHaveBeenCalledWith('mod-1', [
        expect.objectContaining({supportedParameters: [freshParam]}),
      ]);
    });

    it('returns false and shows a toast when createCkvParameters has blocking issues', async () => {
      (createCkvParameters as jest.Mock).mockResolvedValue({
        issues: [{code: 'ERR', message: 'boom', severity: 'FATAL'}],
      });
      const {get, slice} = makeHarness();

      const result = await slice.updateCkvParametersOnly('mod-1', [freshParam]);

      expect(result).toBe(false);
      expect(get().updateModuleCkvsLocal).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith('boom', 'danger');
    });
  });
});
