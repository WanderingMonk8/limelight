import { LimelightController } from './LimelightController';

const mount = document.getElementById('app');
if (mount) {
  mount.style.width = '100vw';
  mount.style.height = '100vh';
  mount.style.padding = '16px';
  mount.style.boxSizing = 'border-box';
  mount.style.background = '#0b0e15';

  const controller = new LimelightController({
    container: mount,
    preset: 'balanced',
  });

  // Expose handle for quick inspection in browser devtools
  (window as unknown as { __limelight?: LimelightController }).__limelight = controller;
}
