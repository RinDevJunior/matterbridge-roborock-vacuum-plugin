import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoborockServiceAreaServer } from '../../behaviors/roborockServiceAreaServer.js';
import { Device } from '../../roborockCommunication/models/index.js';
import { RoborockService } from '../../services/roborockService.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import { asPartial, createMockLogger, setReadOnlyProperty } from '../helpers/testUtils.js';

function createMockDevice(overrides: Partial<RoborockVacuumCleaner> = {}): RoborockVacuumCleaner {
	return asPartial<RoborockVacuumCleaner>({
		device: asPartial<Device>({ duid: 'test-duid' }),
		roborockService: asPartial<RoborockService>({
			setProgress: vi.fn(),
		}),
		log: createMockLogger(),
		getAttribute: vi.fn().mockReturnValue(RvcOperationalState.OperationalState.Running),
		updateAttribute: vi.fn().mockResolvedValue(true),
		finalizeSkipArea: vi.fn().mockResolvedValue({
			updatedProgress: [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				{ areaId: 2, status: ServiceArea.OperationalStatus.Skipped },
				{ areaId: 3, status: ServiceArea.OperationalStatus.Operating },
			],
			nextAreaId: 3,
		}),
		resolveAllRoomsForActiveMap: vi.fn().mockReturnValue([]),
		trySwitchMap: vi.fn().mockResolvedValue(undefined),
		stateOf: vi.fn().mockReturnValue({} as any),
		...overrides,
	});
}

function createServer(
	state: {
		selectedAreas: number[];
		currentArea?: number | null;
		progress?: ServiceArea.Progress[];
		supportedAreas?: ServiceArea.Area[];
	},
	device: RoborockVacuumCleaner,
): RoborockServiceAreaServer {
	const server = Object.create(RoborockServiceAreaServer.prototype) as RoborockServiceAreaServer;
	setReadOnlyProperty(server, 'state', {
		selectedAreas: state.selectedAreas,
		currentArea: state.currentArea ?? null,
		progress: state.progress ?? [],
		supportedAreas: state.supportedAreas ?? [],
	});
	setReadOnlyProperty(server, 'endpoint', device);
	setReadOnlyProperty(server, 'log', device.log);
	return server;
}

function spyOnParentSelectAreas(server: RoborockServiceAreaServer) {
	const spy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
	spy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
	return spy;
}

describe('RoborockServiceAreaServer', () => {
	let device: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		device = createMockDevice();
	});

	describe('selectAreas', () => {
		it('should call resolveAllRoomsForActiveMap when empty input provided', async () => {
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2]);
			const server = createServer({ selectedAreas: [] }, device);

			// Spy on super.selectAreas to verify it's called with resolved areas
			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			expect(vi.mocked(device.resolveAllRoomsForActiveMap)).toHaveBeenCalled();
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2] });
		});

		it('should clear selectedAreas when empty input resolves to empty list', async () => {
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([]);
			const server = createServer({ selectedAreas: [1, 2] }, device);

			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			expect(vi.mocked(device.log.info)).toHaveBeenCalledWith(
				'Clearing selected areas (global cleaning on next start)',
			);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [] });
		});

		it('should not call trySwitchMap on empty input path regardless of activeMapId', async () => {
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2]);
			const server = createServer({ selectedAreas: [] }, device);

			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it('should log populate message when empty input resolves to non-empty list', async () => {
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2]);
			const server = createServer({ selectedAreas: [] }, device);

			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			expect(vi.mocked(device.log.info)).toHaveBeenCalledWith(
				'Populating selected areas with all rooms of active map for global cleaning: 1, 2',
			);
		});

		it('should call trySwitchMap for non-empty input', async () => {
			const server = createServer({ selectedAreas: [] }, device);

			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [3] }));

			expect(vi.mocked(device.trySwitchMap)).toHaveBeenCalledWith([3]);
			expect(vi.mocked(device.resolveAllRoomsForActiveMap)).not.toHaveBeenCalled();
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [3] });
		});

		it('should forward original request to super for non-empty input', async () => {
			const originalRequest = new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] });
			const server = createServer({ selectedAreas: [] }, device);

			const superSelectAreasSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas');
			superSelectAreasSpy.mockResolvedValue({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });

			await server.selectAreas(originalRequest);

			// Verify the original request object is passed unchanged
			expect(superSelectAreasSpy).toHaveBeenCalledWith(originalRequest);
			expect(vi.mocked(device.resolveAllRoomsForActiveMap)).not.toHaveBeenCalled();
		});

		it('should clear progress and forward to super when same list is re-sent while Docked', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Docked);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Completed }),
					],
				},
				device,
			);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

			// Assert
			expect(server['state'].progress).toEqual([]);
			expect(vi.mocked(device.roborockService.setProgress)).toHaveBeenCalledWith('test-duid', []);
			expect(vi.mocked(device.trySwitchMap)).toHaveBeenCalledWith([1, 2]);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2] });
		});

		it.each([
			{ label: 'Charging', operationalState: RvcOperationalState.OperationalState.Charging },
			{ label: 'Stopped', operationalState: RvcOperationalState.OperationalState.Stopped },
			{ label: 'Error', operationalState: RvcOperationalState.OperationalState.Error },
		])(
			'should clear progress and forward to super when same list is re-sent while $label',
			async ({ operationalState }) => {
				// Arrange
				vi.mocked(device.getAttribute).mockReturnValue(operationalState);
				const server = createServer(
					{
						selectedAreas: [1, 2],
						progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed })],
					},
					device,
				);
				const superSelectAreasSpy = spyOnParentSelectAreas(server);

				// Act
				await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

				// Assert
				expect(server['state'].progress).toEqual([]);
				expect(vi.mocked(device.roborockService.setProgress)).toHaveBeenCalledWith('test-duid', []);
				expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2] });
			},
		);

		it('should return Success without touching progress or super when same list is re-sent mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			const progress = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
			];
			const server = createServer({ selectedAreas: [1, 2], progress }, device);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			const response = await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

			// Assert
			expect(response).toEqual({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
			expect(server['state'].selectedAreas).toEqual([1, 2]);
			expect(server['state'].progress).toEqual(progress);
			expect(vi.mocked(device.roborockService.setProgress)).not.toHaveBeenCalled();
			expect(superSelectAreasSpy).not.toHaveBeenCalled();
			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it('should return Success when same set is re-sent in different order or with duplicates mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			const server = createServer({ selectedAreas: [1, 2], progress: [] }, device);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			const reordered = await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [2, 1] }));
			const duplicated = await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 1, 2] }));

			// Assert
			expect(reordered).toEqual({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
			expect(duplicated).toEqual({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
			expect(vi.mocked(device.roborockService.setProgress)).not.toHaveBeenCalled();
			expect(superSelectAreasSpy).not.toHaveBeenCalled();
			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it.each([
			{ label: 'Paused', operationalState: RvcOperationalState.OperationalState.Paused },
			{ label: 'SeekingCharger', operationalState: RvcOperationalState.OperationalState.SeekingCharger },
		])(
			'should return Success without touching progress or super when same list is re-sent while $label',
			async ({ operationalState }) => {
				// Arrange
				vi.mocked(device.getAttribute).mockReturnValue(operationalState);
				const progress = [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating })];
				const server = createServer({ selectedAreas: [1, 2], progress }, device);
				const superSelectAreasSpy = spyOnParentSelectAreas(server);

				// Act
				const response = await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

				// Assert
				expect(response).toEqual({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
				expect(server['state'].progress).toEqual(progress);
				expect(vi.mocked(device.roborockService.setProgress)).not.toHaveBeenCalled();
				expect(superSelectAreasSpy).not.toHaveBeenCalled();
			},
		);

		it('should not write selectedAreas, currentArea or progress via updateAttribute when same list is re-sent mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					currentArea: 2,
					progress: [new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating })],
				},
				device,
			);
			spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

			// Assert
			const attrWrites = vi
				.mocked(device.updateAttribute)
				.mock.calls.filter(([, attr]) => ['progress', 'selectedAreas', 'currentArea'].includes(attr));
			expect(attrWrites).toHaveLength(0);
		});

		it('should return Success without super when empty request resolves to current selection mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2]);
			const progress = [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating })];
			const server = createServer({ selectedAreas: [1, 2], progress }, device);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			const response = await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			// Assert
			expect(response).toEqual({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
			expect(vi.mocked(device.resolveAllRoomsForActiveMap)).toHaveBeenCalledTimes(1);
			expect(server['state'].progress).toEqual(progress);
			expect(vi.mocked(device.roborockService.setProgress)).not.toHaveBeenCalled();
			expect(superSelectAreasSpy).not.toHaveBeenCalled();
			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it('should reset progress and forward resolved rooms to super when empty request resolves to current selection while Docked', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Docked);
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2]);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed })],
				},
				device,
			);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			// Assert
			expect(server['state'].progress).toEqual([]);
			expect(vi.mocked(device.roborockService.setProgress)).toHaveBeenCalledWith('test-duid', []);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2] });
			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it('should clear progress, switch map and forward request to super when different list is sent mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating })],
				},
				device,
			);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [3] }));

			// Assert
			expect(server['state'].progress).toEqual([]);
			expect(vi.mocked(device.roborockService.setProgress)).toHaveBeenCalledWith('test-duid', []);
			expect(vi.mocked(device.trySwitchMap)).toHaveBeenCalledWith([3]);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [3] });
		});

		it('should clear progress, switch map and forward request to super when different list is sent while Docked', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Docked);
			const server = createServer({ selectedAreas: [1, 2], progress: [] }, device);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [3] }));

			// Assert
			expect(vi.mocked(device.trySwitchMap)).toHaveBeenCalledWith([3]);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [3] });
		});

		it('should clear progress and forward resolved rooms to super when empty request resolves to a different selection mid-run', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Running);
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([1, 2, 3]);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating })],
				},
				device,
			);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			// Assert
			expect(server['state'].progress).toEqual([]);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2, 3] });
			expect(vi.mocked(device.log.info)).toHaveBeenCalledWith(
				'Populating selected areas with all rooms of active map for global cleaning: 1, 2, 3',
			);
			expect(vi.mocked(device.trySwitchMap)).not.toHaveBeenCalled();
		});

		it('should clear selectedAreas and forward empty list to super when empty request resolves to empty while idle', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Docked);
			vi.mocked(device.resolveAllRoomsForActiveMap).mockReturnValue([]);
			const server = createServer({ selectedAreas: [] }, device);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [] }));

			// Assert
			expect(vi.mocked(device.log.info)).toHaveBeenCalledWith(
				'Clearing selected areas (global cleaning on next start)',
			);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [] });
		});

		it('should reset progress and forward request to super when operationalState is undefined and list is unchanged', async () => {
			// Arrange
			vi.mocked(device.getAttribute).mockReturnValue(undefined);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed })],
				},
				device,
			);
			const superSelectAreasSpy = spyOnParentSelectAreas(server);

			// Act
			await server.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }));

			// Assert
			expect(server['state'].progress).toEqual([]);
			expect(vi.mocked(device.roborockService.setProgress)).toHaveBeenCalledWith('test-duid', []);
			expect(vi.mocked(device.trySwitchMap)).toHaveBeenCalledWith([1, 2]);
			expect(superSelectAreasSpy).toHaveBeenCalledWith({ newAreas: [1, 2] });
		});
	});

	describe('skipArea', () => {
		it('should return InvalidInMode when operational state is Docked', async () => {
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Docked);
			const server = createServer({ selectedAreas: [1, 2], currentArea: 1 }, device);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 1 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidInMode);
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should return InvalidInMode when operational state is Stopped', async () => {
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Stopped);
			const server = createServer({ selectedAreas: [1, 2], currentArea: 1 }, device);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 1 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidInMode);
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should allow skipArea when operational state is Paused', async () => {
			vi.mocked(device.getAttribute).mockReturnValue(RvcOperationalState.OperationalState.Paused);
			const server = createServer(
				{
					selectedAreas: [1, 2],
					currentArea: 1,
					progress: [new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating })],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 1 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.Success);
			expect(superSkipAreaSpy).toHaveBeenCalledWith({ skippedArea: 1 });
			expect(device.finalizeSkipArea).toHaveBeenCalledWith(1);
		});

		it('should return InvalidAreaList when selectedAreas is empty', async () => {
			const server = createServer({ selectedAreas: [] }, device);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 1 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidAreaList);
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should return InvalidSkippedArea when skippedArea is not in selectedAreas', async () => {
			const server = createServer({ selectedAreas: [1, 2], currentArea: 1 }, device);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 99 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidSkippedArea);
			expect(response.statusText).toBe('AreaID 99 is not in the selected areas list');
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should return InvalidInMode with correct message when skippedArea is not the currentArea (#172 regression)', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 3 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidInMode);
			expect(response.statusText).toBe('AreaID 3 is not the area currently being cleaned');
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should return InvalidInMode when currentArea is null and progress is empty', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: null,
					progress: [],
				},
				device,
			);
			vi.mocked(device.getAttribute).mockImplementation((_id, attr) =>
				attr === 'progress' ? [] : RvcOperationalState.OperationalState.Running,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 1 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidInMode);
			expect(superSkipAreaSpy).toHaveBeenCalledTimes(0);
		});

		it('should call super.skipArea and finalizeSkipArea on success when currentArea matches', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.Success);
			expect(superSkipAreaSpy).toHaveBeenCalledWith({ skippedArea: 2 });
			expect(device.finalizeSkipArea).toHaveBeenCalledWith(2);
		});

		it('should call super.skipArea and finalizeSkipArea on success when currentArea is null but progress is non-empty', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: null,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.Success);
			expect(superSkipAreaSpy).toHaveBeenCalledWith({ skippedArea: 2 });
			expect(device.finalizeSkipArea).toHaveBeenCalledWith(2);
		});

		it('should return native response unchanged when super.skipArea returns non-Success status', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			const nativeErrorResponse = {
				status: ServiceArea.SkipAreaStatus.InvalidSkippedArea,
				statusText: 'Native error',
			};
			superSkipAreaSpy.mockResolvedValue(nativeErrorResponse);

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			expect(response).toEqual(nativeErrorResponse);
			expect(device.finalizeSkipArea).not.toHaveBeenCalled();
		});

		it('should map handler error to InvalidInMode and not call finalizeSkipArea', async () => {
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);

			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockRejectedValue(new Error('Handler failed'));

			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			expect(response.status).toBe(ServiceArea.SkipAreaStatus.InvalidInMode);
			expect(response.statusText).toBe('');
			expect(device.finalizeSkipArea).not.toHaveBeenCalled();
		});

		it('should set state.progress and state.currentArea from finalizeSkipArea result without calling updateAttribute', async () => {
			// Arrange
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
						new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
					],
				},
				device,
			);
			const updatedProgress: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Skipped }),
				new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Operating }),
			];
			vi.mocked(device.finalizeSkipArea).mockResolvedValueOnce({ updatedProgress, nextAreaId: 3 });
			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			// Act
			const response = await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			// Assert
			expect(response.status).toBe(ServiceArea.SkipAreaStatus.Success);
			expect(server['state'].progress).toEqual(updatedProgress);
			expect(server['state'].currentArea).toBe(3);
			const progressOrCurrentAreaWrites = vi
				.mocked(device.updateAttribute)
				.mock.calls.filter(([, attr]) => attr === 'progress' || attr === 'currentArea');
			expect(progressOrCurrentAreaWrites).toHaveLength(0);
		});

		it('should keep previous progress status when finalizeSkipArea result is mutated after skipArea', async () => {
			// Arrange
			const server = createServer(
				{
					selectedAreas: [1, 2, 3],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
					],
				},
				device,
			);
			const returnedEntry = new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed });
			vi.mocked(device.finalizeSkipArea).mockResolvedValueOnce({
				updatedProgress: [returnedEntry],
				nextAreaId: 3,
			});
			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			// Act
			await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));
			returnedEntry.status = ServiceArea.OperationalStatus.Pending;

			// Assert
			expect(server['state'].progress.find((entry) => entry.areaId === 1)?.status).toBe(
				ServiceArea.OperationalStatus.Completed,
			);
		});

		it('should set state.currentArea to null when finalizeSkipArea reports no next area', async () => {
			// Arrange
			const server = createServer(
				{
					selectedAreas: [1, 2],
					currentArea: 2,
					progress: [
						new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
						new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
					],
				},
				device,
			);
			const updatedProgress: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Skipped }),
			];
			vi.mocked(device.finalizeSkipArea).mockResolvedValueOnce({ updatedProgress, nextAreaId: null });
			const superSkipAreaSpy = vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea');
			superSkipAreaSpy.mockResolvedValue({ status: ServiceArea.SkipAreaStatus.Success, statusText: '' });

			// Act
			await server.skipArea(new ServiceArea.SkipAreaRequest({ skippedArea: 2 }));

			// Assert
			expect(server['state'].progress).toEqual(updatedProgress);
			expect(server['state'].currentArea).toBeNull();
		});
	});
});
