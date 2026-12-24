import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');

describe('Feature 002 US6 — Hardware Feasibility & External Readiness Honesty (T043, SC-011, SC-012)', () => {
  it('verifies research.md §R-16 compares dual-processor vs single-processor across all 11 budgets with hardware/radio left open', () => {
    const researchPath = path.join(repoRoot, 'specs/002-ai-ritual-companion/research.md');
    const content = fs.readFileSync(researchPath, 'utf8');

    expect(content).toContain('R-16');
    expect(content).toContain('Dual-Processor');
    expect(content).toContain('Single-Processor');
    expect(content).toContain('OPEN / PENDING PHYSICAL BENCH & FIELD VALIDATION');

    const budgetDimensions = [
      'CPU & RAM',
      'Storage Capacity',
      'Offline Map & Audio Package Sizes',
      'Battery Endurance',
      'Thermal Behavior',
      'GNSS Performance',
      'Speaker Audibility',
      'Microphone & Experimental ASR',
      'Haptics & Display Usability',
      'IoT Power Consumption',
      'Durability & Operational Reliability'
    ];
    for (const dim of budgetDimensions) {
      expect(content, `Missing budget dimension: ${dim}`).toContain(dim);
    }

    // Hardware/radio choices remain open
    expect(content).toContain('LoRaWAN');
    expect(content).toContain('LTE-M');
    expect(content).toContain('NB-IoT');
    expect(content).toMatch(/without.*selecting a final chip|remain undecided|not.*lock/i);
  });

  it('verifies all 5 external readiness gates in data/PRE-DEMO-GATES.md remain explicitly OPEN / UNVERIFIED', () => {
    const gatesPath = path.join(repoRoot, 'data/PRE-DEMO-GATES.md');
    const content = fs.readFileSync(gatesPath, 'utf8');

    expect(content).toContain('Technical Completion');
    expect(content).toContain('Gate 1');
    expect(content).toContain('Gate 2');
    expect(content).toContain('Gate 3');
    expect(content).toContain('Gate 4');
    expect(content).toContain('Gate 5');
    expect(content).toContain('CST');

    const openMatches = content.match(/\*\*OPEN \/ UNVERIFIED\*\*/g) ?? [];
    expect(openMatches.length).toBeGreaterThanOrEqual(5);
  });
});
