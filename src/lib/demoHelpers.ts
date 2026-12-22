export function riskChipClass(level: string): string {
  switch (level) {
    case 'critical':
      return 'chip-red';
    case 'high':
      return 'chip-orange';
    case 'medium':
      return 'chip-amber';
    default:
      return 'chip-green';
  }
}
