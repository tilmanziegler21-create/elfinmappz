import { useEffect, useState } from "react";

export function HomeSlider({
  slides,
  onOpen,
}: {
  slides: { src: string; label: string; section: string }[];
  onOpen: (section: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const count = slides.length;

  useEffect(() => {
    if (count < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % count), 6000);
    return () => window.clearInterval(timer);
  }, [count, index]);

  if (!count) return null;
  const slide = slides[index] ?? slides[0];

  function go(next: number) {
    setIndex((next + count) % count);
  }

  return (
    <div className="home-slider">
      <button type="button" className="home-slide" aria-label={slide.label} onClick={() => onOpen(slide.section)}>
        <img src={slide.src} alt="" />
      </button>
      {count > 1 ? (
        <>
          <button type="button" className="home-slider-arrow is-prev" aria-label="Предыдущий слайд" onClick={() => go(index - 1)}>‹</button>
          <button type="button" className="home-slider-arrow is-next" aria-label="Следующий слайд" onClick={() => go(index + 1)}>›</button>
          <div className="home-slider-dots" role="tablist" aria-label="Слайды">
            {slides.map((item, itemIndex) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={itemIndex === index}
                aria-label={item.label}
                className={itemIndex === index ? "is-on" : ""}
                onClick={() => setIndex(itemIndex)}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
