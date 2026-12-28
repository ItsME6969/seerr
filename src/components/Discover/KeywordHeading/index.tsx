import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';

interface KeywordHeadingProps {
  title: string;
  keywordTitle: string;
}

const KeywordHeading = ({ title, keywordTitle }: KeywordHeadingProps) => {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const keywordRef = useRef<HTMLSpanElement>(null);
  const [keywordShift, setKeywordShift] = useState(0);
  const [isKeywordOverflowing, setIsKeywordOverflowing] = useState(false);

  useEffect(() => {
    const updateKeywordOverflow = () => {
      const viewport = viewportRef.current;
      const keyword = keywordRef.current;

      if (!viewport || !keyword) {
        return;
      }

      const shift = Math.min(0, viewport.clientWidth - keyword.scrollWidth);
      setKeywordShift(shift);
      setIsKeywordOverflowing(shift < 0);
    };

    updateKeywordOverflow();

    const resizeObserver = new ResizeObserver(updateKeywordOverflow);
    if (viewportRef.current) {
      resizeObserver.observe(viewportRef.current);
    }
    if (keywordRef.current) {
      resizeObserver.observe(keywordRef.current);
    }

    return () => resizeObserver.disconnect();
  }, [keywordTitle, title]);

  if (!keywordTitle) {
    return title;
  }

  const keywordStart = title.indexOf(keywordTitle);
  if (keywordStart < 0) {
    return title;
  }

  const trailingText = title.slice(keywordStart + keywordTitle.length);
  const marqueeText =
    trailingText === '"' ? `${keywordTitle}${trailingText}` : keywordTitle;

  return (
    <span className="flex min-w-0 items-center">
      <span className="text-overseerr shrink-0">
        {title.slice(0, keywordStart)}
      </span>
      <span
        ref={viewportRef}
        className="min-w-0 flex-initial overflow-hidden whitespace-nowrap"
      >
        <span
          ref={keywordRef}
          className={`text-overseerr inline-block ${
            isKeywordOverflowing ? 'search-placeholder-marquee' : ''
          }`}
          style={
            {
              '--search-placeholder-shift': `${keywordShift}px`,
            } as CSSProperties
          }
        >
          {marqueeText}
        </span>
      </span>
      {trailingText !== '"' && (
        <span className="text-overseerr shrink-0">{trailingText}</span>
      )}
    </span>
  );
};

export default KeywordHeading;
