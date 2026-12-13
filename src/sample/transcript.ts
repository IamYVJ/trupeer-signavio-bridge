// Fictional spoken walkthrough, used to demo the AI transcript step.
export const sampleTranscript = `Okay so, hi everyone, let me walk you through how we buy things at Northwind. So it starts when somebody in a team needs something, they raise a purchase request in the system. Um, their manager then looks at it and approves it. If it's over ten thousand euros, it also needs the finance director's sign off, otherwise we move straight on.
Then procurement creates the purchase order and sends it to the supplier. While we wait, the supplier confirms the order and, at the same time, the warehouse gets told what's coming so they can plan space. When the goods arrive the warehouse books the goods receipt.
After that the supplier's invoice comes in and accounts payable does a three way match between the order, the receipt and the invoice. If it doesn't match they chase the supplier to fix it, and if it does they just approve it. Finally we pay the invoice on the due date and that's it, we archive the documents.`;

export const sampleTranscriptSop = `1. Raise purchase request
2. Manager approves request
3. If order is over 10,000 euros then Finance director signs off
4. Create purchase order
5. Send purchase order to supplier
6. In parallel: Supplier confirms order; Warehouse plans receiving space
7. Book goods receipt
8. Receive supplier invoice
9. Perform three-way match
10. If invoice matches then Approve invoice else Chase supplier to correct invoice
11. Pay invoice on due date
12. Archive documents`;
