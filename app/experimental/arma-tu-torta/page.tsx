import type { Metadata } from 'next';
import ArmaTuTortaVivo from '@/components/ArmaTuTortaVivo';

// Prototipo en revisión. La página pública sigue siendo /arma-tu-torta.
export const metadata: Metadata = {
  title: 'Prototipo: Arma tu Torta en vivo — Galdi',
  robots: { index: false, follow: false },
};

export default function PrototipoArmaTuTorta() {
  return (
    <main>
      <ArmaTuTortaVivo />
    </main>
  );
}
