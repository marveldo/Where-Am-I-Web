import { GuideTour } from './GuideTour';

export const metadata = { title: 'How to use · Where Am I' };

export default function Guide() {
  return (
    <section className="page guide"><div className="wrap">
      <h1>How it works</h1>
      <p className="lead">What do you want to do?</p>
      <GuideTour />
    </div></section>
  );
}
