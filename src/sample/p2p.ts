// Fictional sample data (no real company): a Procure-to-Pay process.
//  - the reference model = the process AS DESIGNED, as it would sit in Signavio
//  - four variants = the same process AS PRACTISED by regional teams, written as SOP text
//    (this is what Trupeer produces from walkthrough recordings and documents)

import { sopToModel } from '../core/sop';
import type { ProcessModel, Variant } from '../core/types';

export const referenceModel: ProcessModel = {
  id: 'p2p_designed',
  name: 'Procure-to-Pay (as designed)',
  doc: 'Group standard process, owned by Global Process Office. Fictional sample.',
  nodes: [
    { id: 's', type: 'start', name: 'Need identified' },
    { id: 't1', type: 'task', name: 'Create purchase requisition' },
    { id: 't2', type: 'task', name: 'Approve requisition' },
    { id: 't3', type: 'task', name: 'Create purchase order' },
    { id: 't4', type: 'task', name: 'Send PO to supplier' },
    { id: 't5', type: 'task', name: 'Receive goods' },
    { id: 't6', type: 'task', name: 'Receive supplier invoice' },
    { id: 't7', type: 'task', name: 'Three-way match' },
    { id: 'g1', type: 'xor', name: 'Invoice matches?' },
    { id: 't8', type: 'task', name: 'Resolve invoice discrepancy' },
    { id: 't9', type: 'task', name: 'Approve invoice for payment' },
    { id: 't10', type: 'task', name: 'Pay supplier' },
    { id: 'e', type: 'end', name: 'Supplier paid' },
  ],
  edges: [
    { id: 'f1', from: 's', to: 't1' },
    { id: 'f2', from: 't1', to: 't2' },
    { id: 'f3', from: 't2', to: 't3' },
    { id: 'f4', from: 't3', to: 't4' },
    { id: 'f5', from: 't4', to: 't5' },
    { id: 'f6', from: 't5', to: 't6' },
    { id: 'f7', from: 't6', to: 't7' },
    { id: 'f8', from: 't7', to: 'g1' },
    { id: 'f9', from: 'g1', to: 't9', label: 'Yes' },
    { id: 'f10', from: 'g1', to: 't8', label: 'No' },
    { id: 'f11', from: 't8', to: 't7' }, // loop back
    { id: 'f12', from: 't9', to: 't10' },
    { id: 'f13', from: 't10', to: 'e' },
  ],
};

const SOP = {
  india: `1. Employee creates purchase requisition
2. Manager approves requisition
3. Check budget availability
4. Create purchase order
5. Send PO to supplier
6. Receive goods
7. Receive supplier invoice
8. Three-way match invoice
9. If invoice does not match then Resolve invoice discrepancy
10. Approve invoice for payment
11. Pay supplier`,
  eu: `1. Employee creates purchase requisition
2. Manager approves requisition
3. If order value is above 10000 then Procurement head signs off high-value order
4. Create purchase order
5. Send PO to supplier
6. Receive supplier invoice
7. Receive goods
8. Three-way match invoice
9. If invoice does not match then Resolve invoice discrepancy
10. Approve invoice for payment
11. Pay supplier`,
  us: `1. Employee creates purchase requisition
2. Create purchase order
3. Send PO to supplier
4. Receive supplier invoice
5. Receive goods
6. Three-way match invoice
7. Approve invoice for payment
8. Pay supplier by credit card`,
  latam: `1. Employee fills paper purchase form
2. Manager signs paper form
3. Create purchase order
4. Print and sign PO
5. Email PO to supplier
6. Receive goods
7. Receive supplier invoice
8. Approve invoice for payment
9. Pay supplier via manual payment run`,
};

export const sampleVariants: Variant[] = [
  { id: 'india', name: 'India – Mumbai shared services', cases: 480, model: sopToModel(SOP.india, 'P2P – India', 'india') },
  { id: 'eu', name: 'Europe – Germany', cases: 300, model: sopToModel(SOP.eu, 'P2P – Europe', 'eu') },
  { id: 'us', name: 'US – East region', cases: 220, model: sopToModel(SOP.us, 'P2P – US', 'us') },
  { id: 'latam', name: 'LATAM – Brazil', cases: 100, model: sopToModel(SOP.latam, 'P2P – LATAM', 'latam') },
];

export const sampleSopText = SOP.eu;
