export type ProductId = 'gold' | 'lowercase' | 'plus';

export type PreviewProduct = {
  id: ProductId;
  name: string;
  kind: 'One-time purchase' | 'Subscription';
  description: string;
};

// This optional feature uses local concept IDs, not App Store product identifiers.
export const previewCatalog: PreviewProduct[] = [
  { id: 'gold', name: 'Gold mode', kind: 'One-time purchase', description: 'The same direction. Considerably more gold.' },
  { id: 'lowercase', name: 'lowercase mode', kind: 'One-time purchase', description: 'less capital. same guy.' },
  { id: 'plus', name: 'Guy Plus', kind: 'Subscription', description: 'A statistically unnecessary level of detail. Includes a freshness limit in Settings.' },
];
