import CachedImage from '@app/components/Common/CachedImage';
import Slider from '@app/components/Slider';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { StarIcon, UserCircleIcon, XMarkIcon } from '@heroicons/react/24/solid';
import { useState } from 'react';
import { useIntl } from 'react-intl';
import ReactMarkdown from 'react-markdown';
import useSWR from 'swr';

const messages = defineMessages('components.MovieDetails', {
  reviews: 'Reviews',
  reviewCount: '{count, plural, one {# review} other {# reviews}}',
  readMore: 'Read full review',
  noReviews: 'No reviews available.',
});

interface MovieReview {
  id: string;
  author: string;
  avatarPath?: string | null;
  rating?: number | null;
  content: string;
  createdAt: string;
  url: string;
}

interface MovieReviewsResponse {
  totalResults: number;
  results: MovieReview[];
}

const avatarUrl = (path?: string | null) =>
  path?.startsWith('/') ? `https://image.tmdb.org/t/p/w185${path}` : path;

const formatReviewDate = (date: string) =>
  new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(date));

const reviewMarkdownElements = ['p', 'strong', 'em', 'br'] as const;

const ReviewAvatar = ({ review }: { review: MovieReview }) => {
  const src = avatarUrl(review.avatarPath);
  return src ? (
    <CachedImage
      type={review.avatarPath?.startsWith('/') ? 'tmdb' : 'avatar'}
      src={src}
      alt=""
      width={40}
      height={40}
      className="h-10 w-10 rounded-full object-cover"
    />
  ) : (
    <UserCircleIcon className="h-10 w-10 text-gray-500" />
  );
};

const ReviewStars = ({
  rating,
  className = '',
}: {
  rating?: number | null;
  className?: string;
}) => (
  <div
    className={`flex gap-0.5 ${className}`}
    aria-label={rating ? `${rating}/10` : undefined}
  >
    {[0, 1, 2, 3, 4].map((star) => {
      const fillPercentage =
        Math.max(0, Math.min(1, (rating ?? 0) / 2 - star)) * 100;

      return (
        <span key={star} className="relative inline-block h-4 w-4">
          <StarIcon className="absolute inset-0 h-4 w-4 text-gray-700" />
          <span
            className="absolute inset-y-0 left-0 overflow-hidden"
            style={{ width: `${fillPercentage}%` }}
          >
            <StarIcon className="h-4 w-4 max-w-none text-[#c084fc]" />
          </span>
        </span>
      );
    })}
  </div>
);

const MovieReviews = ({
  mediaId,
  mediaType = 'movie',
}: {
  mediaId: number;
  mediaType?: 'movie' | 'tv';
}) => {
  const intl = useIntl();
  const [selectedReview, setSelectedReview] = useState<MovieReview>();
  const { data, error } = useSWR<MovieReviewsResponse>(
    `/api/v1/${mediaType}/${mediaId}/reviews`
  );

  if (error || !data) return null;
  if (!data.results.length) return null;

  const cards = data.results.slice(0, 10).map((review) => (
    <button
      key={review.id}
      type="button"
      onClick={() => setSelectedReview(review)}
      className="flex h-48 w-80 flex-col whitespace-normal rounded-xl border border-gray-700 bg-gray-800/80 p-4 text-left shadow transition hover:border-gray-500 hover:bg-gray-700/80"
      aria-label={intl.formatMessage(messages.readMore)}
    >
      <div className="flex items-center gap-3">
        <ReviewAvatar review={review} />
        <div className="min-w-0">
          <div className="truncate font-semibold text-white">
            {review.author}
          </div>
          <div className="text-xs text-gray-400">
            {formatReviewDate(review.createdAt)}
          </div>
        </div>
      </div>
      <ReviewStars rating={review.rating} className="pt-2" />
      <div
        className="prose prose-invert mt-3 h-16 overflow-hidden text-sm leading-5 text-gray-300"
        style={{
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
        }}
      >
        <ReactMarkdown
          allowedElements={reviewMarkdownElements}
          skipHtml
          components={{
            p: ({ children }) => <span className="block">{children}</span>,
          }}
        >
          {review.content}
        </ReactMarkdown>
      </div>
      <span className="mt-auto block pt-2 text-xs font-semibold text-indigo-300">
        {intl.formatMessage(messages.readMore)}
      </span>
    </button>
  ));

  return (
    <>
      <div className="slider-header">
        <div className="slider-title">
          <span>{intl.formatMessage(messages.reviews)}</span>
          <span className="ml-2 text-sm font-normal text-gray-400">
            {intl.formatMessage(messages.reviewCount, {
              count: data.totalResults,
            })}
          </span>
        </div>
      </div>
      <Slider
        sliderKey="reviews"
        isLoading={false}
        isEmpty={false}
        items={cards}
      />
      {selectedReview && (
        <Dialog
          open
          onClose={() => setSelectedReview(undefined)}
          className="relative z-50"
        >
          <div
            className="fixed inset-0 bg-[#080611]/85 backdrop-blur-sm"
            aria-hidden="true"
          />
          <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-4">
            <DialogPanel className="relative max-h-[90vh] w-[92vw] max-w-3xl overflow-y-auto overflow-x-hidden rounded-lg border border-[#8067d8]/60 bg-gradient-to-br from-[#1f2937] via-[#111827] to-[#211a3d] p-6 shadow-[0_0_35px_rgba(128,103,216,0.25)]">
              <button
                type="button"
                onClick={() => setSelectedReview(undefined)}
                className="absolute right-4 top-4 rounded-full p-1 text-gray-400 transition hover:bg-[#6d5ce7]/30 hover:text-[#d8b4fe]"
                aria-label={intl.formatMessage(globalMessages.close)}
              >
                <XMarkIcon className="h-6 w-6" />
              </button>
              <div className="flex items-center gap-3 pr-10">
                <ReviewAvatar review={selectedReview} />
                <div className="min-w-0">
                  <DialogTitle className="truncate text-base font-semibold text-[#f5f3ff]">
                    {selectedReview.author}
                  </DialogTitle>
                  <div className="text-sm text-[#b8b2d4]">
                    {formatReviewDate(selectedReview.createdAt)}
                  </div>
                </div>
              </div>
              <ReviewStars rating={selectedReview.rating} className="mt-2" />
              <div className="prose prose-sm prose-invert mt-3 max-w-none break-words text-sm leading-5 text-[#e5e1f5] [overflow-wrap:anywhere]">
                <ReactMarkdown
                  allowedElements={reviewMarkdownElements}
                  skipHtml
                >
                  {selectedReview.content}
                </ReactMarkdown>
              </div>
            </DialogPanel>
          </div>
        </Dialog>
      )}
    </>
  );
};

export default MovieReviews;
