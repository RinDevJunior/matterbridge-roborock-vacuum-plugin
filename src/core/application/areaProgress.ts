import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';

const ACTIVELY_CLEANING_OPERATIONAL_STATES: ReadonlySet<RvcOperationalState.OperationalState> = new Set([
	RvcOperationalState.OperationalState.Running,
	RvcOperationalState.OperationalState.Paused,
	RvcOperationalState.OperationalState.SeekingCharger,
	RvcOperationalState.OperationalState.EmptyingDustBin,
	RvcOperationalState.OperationalState.CleaningMop,
	RvcOperationalState.OperationalState.FillingWaterTank,
	RvcOperationalState.OperationalState.UpdatingMaps,
]);

export function isActivelyCleaningOperationalState(
	operationalState: RvcOperationalState.OperationalState | undefined,
): boolean {
	return operationalState !== undefined && ACTIVELY_CLEANING_OPERATIONAL_STATES.has(operationalState);
}

export function buildProgressUpdate(
	existing: ServiceArea.Progress[],
	selectedAreas: number[],
	activeAreaId: number | null,
	estimatedTimeForActiveArea?: number | null,
): ServiceArea.Progress[] {
	const progressMap = new Map<number, ServiceArea.Progress>(existing.map((p) => [p.areaId, p]));

	for (const areaId of selectedAreas) {
		if (!progressMap.has(areaId)) {
			const newEntry = new ServiceArea.Progress({
				areaId,
				status: ServiceArea.OperationalStatus.Pending,
			});
			if (areaId === activeAreaId && estimatedTimeForActiveArea !== undefined) {
				newEntry.estimatedTime = estimatedTimeForActiveArea ?? null;
			}
			progressMap.set(areaId, newEntry);
		}
	}

	for (const areaId of progressMap.keys()) {
		if (!selectedAreas.includes(areaId)) {
			progressMap.delete(areaId);
		}
	}

	if (activeAreaId !== null) {
		for (const [areaId, progress] of progressMap.entries()) {
			if (areaId === activeAreaId) {
				progress.status = ServiceArea.OperationalStatus.Operating;
			} else if (progress.status === ServiceArea.OperationalStatus.Operating) {
				progress.status = ServiceArea.OperationalStatus.Completed;
			}
		}
	}

	return Array.from(progressMap.values());
}

export function finalizeProgressOnRunEnd(existing: ServiceArea.Progress[]): ServiceArea.Progress[] {
	return existing.map((entry) => {
		if (entry.status === ServiceArea.OperationalStatus.Operating) {
			return new ServiceArea.Progress({ ...entry, status: ServiceArea.OperationalStatus.Completed });
		}
		if (entry.status === ServiceArea.OperationalStatus.Pending) {
			return new ServiceArea.Progress({ ...entry, status: ServiceArea.OperationalStatus.Skipped });
		}
		return new ServiceArea.Progress(entry);
	});
}

export function isProgressFinalized(progress: ServiceArea.Progress[]): boolean {
	return (
		progress.length > 0 &&
		progress.every(
			(entry) =>
				entry.status === ServiceArea.OperationalStatus.Completed ||
				entry.status === ServiceArea.OperationalStatus.Skipped,
		)
	);
}

export function getNextPendingArea(
	selectedAreas: number[],
	progress: ServiceArea.Progress[],
	afterSkippedId: number,
): number | null {
	const skippedIndex = selectedAreas.indexOf(afterSkippedId);
	if (skippedIndex === -1) {
		return null;
	}

	const progressMap = new Map(progress.map((entry) => [entry.areaId, entry.status]));

	for (let index = skippedIndex + 1; index < selectedAreas.length; index++) {
		const areaId = selectedAreas[index];
		const status = progressMap.get(areaId);
		if (status === undefined || status === ServiceArea.OperationalStatus.Pending) {
			return areaId;
		}
	}

	return null;
}

export function markAreaSkipped(
	progress: ServiceArea.Progress[],
	selectedAreas: number[],
	skippedAreaId: number,
	nextAreaId: number | null,
): ServiceArea.Progress[] {
	const progressMap = new Map<number, ServiceArea.Progress>(progress.map((entry) => [entry.areaId, { ...entry }]));

	for (const areaId of selectedAreas) {
		if (!progressMap.has(areaId)) {
			progressMap.set(
				areaId,
				new ServiceArea.Progress({
					areaId,
					status: ServiceArea.OperationalStatus.Pending,
				}),
			);
		}
	}

	const skippedEntry = progressMap.get(skippedAreaId);
	if (skippedEntry) {
		skippedEntry.status = ServiceArea.OperationalStatus.Skipped;
	}

	if (nextAreaId !== null) {
		const nextEntry = progressMap.get(nextAreaId);
		if (nextEntry) {
			nextEntry.status = ServiceArea.OperationalStatus.Operating;
		}
	}

	return Array.from(progressMap.values());
}
