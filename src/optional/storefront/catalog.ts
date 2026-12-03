export type ProductId = 'gold' | 'lowercase' | 'plus';

export type PreviewProduct = {
  id: ProductId;
  name: string;
  kind: 'One-time purchase' | 'Subscription';
  price: string;
  description: string;
};

export const previewCatalog: PreviewProduct[] = [
  { id: 'gold', name: 'Gold mode', kind: 'One-time purchase', price: '$24.99', description: 'Wrap the viewer in gilded riches worth of the guy himself' },
  { id: 'lowercase', name: 'lowercase mode', kind: 'One-time purchase', price: '$0.99', description: 'give every label the day off from using capital letters.' },
  { id: 'plus', name: 'Guy Plus', kind: 'Subscription', price: '$14.99 / month', description: 'Get boardroom briefings, printable bearing certificates, activity details, and a custom freshness limit. Only for true fans' },
];
