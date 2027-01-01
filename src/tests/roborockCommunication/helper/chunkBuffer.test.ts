import { describe, expect, it } from 'vitest';

import { ChunkBuffer } from '../../../roborockCommunication/helper/chunkBuffer.js';

describe('ChunkBuffer', () => {
	it('starts empty and appends/resets correctly', () => {
		const cb = new ChunkBuffer();
		expect(cb.get().length).toBe(0);

		const a = Buffer.from([1, 2]);
		cb.append(a);
		expect(cb.get()).toEqual(a);

		const b = Buffer.from([3, 4]);
		cb.append(b);
		expect(cb.get()).toEqual(Buffer.from([1, 2, 3, 4]));

		cb.reset();
		expect(cb.get().length).toBe(0);
	});

	it('should keep the rest of the buffer when consume() removes a prefix', () => {
		// Arrange
		const cb = new ChunkBuffer();
		cb.append(Buffer.from([1, 2, 3, 4, 5]));
		// Act
		cb.consume(2);
		// Assert
		expect(cb.get()).toEqual(Buffer.from([3, 4, 5]));
	});

	it('should leave an empty buffer when consume() removes everything, and accept appends afterwards', () => {
		// Arrange
		const cb = new ChunkBuffer();
		cb.append(Buffer.from([1, 2]));
		// Act
		cb.consume(2);
		// Assert
		expect(cb.get().length).toBe(0);
		cb.append(Buffer.from([9]));
		expect(cb.get()).toEqual(Buffer.from([9]));
	});
});
