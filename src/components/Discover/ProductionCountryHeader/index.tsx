import defineMessages from '@app/utils/defineMessages';
import { FilmIcon, TvIcon } from '@heroicons/react/24/outline';
import { countries } from 'country-flag-icons';
import 'country-flag-icons/3x2/flags.css';
import Link from 'next/link';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Discover.ProductionCountryHeader', {
  productionCountry: 'Production Country',
  movies: 'Movies',
  series: 'Series',
  filteredMovies: 'Movies produced in {country}',
  filteredSeries: 'Series produced in {country}',
});

const ProductionCountryHeader = ({
  countryCode,
  mediaType,
}: {
  countryCode?: string;
  mediaType: 'movie' | 'tv';
}) => {
  const intl = useIntl();

  if (!countryCode) {
    return null;
  }

  const countryName =
    intl.formatDisplayName(countryCode, {
      type: 'region',
      fallback: 'none',
    }) ?? countryCode;
  const isTv = mediaType === 'tv';
  const mediaLabel = intl.formatMessage(
    isTv ? messages.series : messages.movies
  );
  const description = intl.formatMessage(
    isTv ? messages.filteredSeries : messages.filteredMovies,
    { country: countryName }
  );
  const MediaIcon = isTv ? TvIcon : FilmIcon;

  return (
    <section className="relative mb-2 overflow-hidden rounded-2xl border border-gray-700/80 bg-gray-900/70 shadow-2xl shadow-black/20 md:mb-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_15%,rgba(139,92,246,0.2),transparent_36%),linear-gradient(135deg,rgba(30,41,59,0.9),rgba(15,23,42,0.98))]" />
      <div className="relative flex items-center gap-4 p-6 sm:gap-6 sm:p-8">
        <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/20 p-3 sm:h-24 sm:w-36">
          {countries.includes(countryCode) ? (
            <span
              className={`flag:${countryCode} text-5xl sm:text-6xl`}
              aria-label={countryName}
            />
          ) : (
            <MediaIcon className="h-12 w-12 text-gray-500" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-300">
            <span className="rounded-full bg-purple-500/15 px-3 py-1">
              {intl.formatMessage(messages.productionCountry)}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
            {countryName}
          </h1>
          <p className="mt-1 text-sm text-gray-300 sm:text-base">
            {description}
          </p>
          <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-gray-700 bg-gray-950/30 px-3 py-2 text-sm text-gray-300">
            <MediaIcon className="h-4 w-4 text-purple-300" aria-hidden="true" />
            {mediaLabel}
          </div>
        </div>
      </div>
    </section>
  );
};

export const ProductionCountryMediaToggle = ({
  countryCode,
  mediaType,
  sortBy,
}: {
  countryCode?: string;
  mediaType: 'movie' | 'tv';
  sortBy?: string;
}) => {
  if (!countryCode) {
    return null;
  }

  const query = `productionCountry=${countryCode}${sortBy ? `&sortBy=${sortBy}` : ''}`;

  return (
    <div className="mr-0 flex w-fit overflow-hidden rounded-md border border-gray-500 text-sm md:mr-2">
      <Link
        href={`/discover/movies?${query}`}
        className={`px-4 py-2 ${mediaType === 'movie' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'}`}
      >
        <FilmIcon className="mr-1 inline-block h-4 w-4 align-text-bottom" />
        Movies
      </Link>
      <Link
        href={`/discover/tv?${query}`}
        className={`border-l border-gray-500 px-4 py-2 ${mediaType === 'tv' ? 'bg-purple-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'}`}
      >
        <TvIcon className="mr-1 inline-block h-4 w-4 align-text-bottom" />
        Series
      </Link>
    </div>
  );
};

export default ProductionCountryHeader;
