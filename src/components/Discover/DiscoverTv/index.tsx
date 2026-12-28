import Button from '@app/components/Common/Button';
import Header from '@app/components/Common/Header';
import ListView from '@app/components/Common/ListView';
import PageTitle from '@app/components/Common/PageTitle';
import type { FilterOptions } from '@app/components/Discover/constants';
import {
  countActiveFilters,
  prepareFilterValues,
} from '@app/components/Discover/constants';
import FilterSlideover from '@app/components/Discover/FilterSlideover';
import ProductionCountryHeader, {
  ProductionCountryMediaToggle,
} from '@app/components/Discover/ProductionCountryHeader';
import useDiscover from '@app/hooks/useDiscover';
import { useUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { BarsArrowDownIcon, FunnelIcon } from '@heroicons/react/24/solid';
import type { TvSortOptions as TMDBSortOptions } from '@server/api/themoviedb';
import type { TvResult } from '@server/models/Search';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Discover.DiscoverTv', {
  discovertv: 'Series',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  sortPopularityAsc: 'Popularity Ascending',
  sortPopularityDesc: 'Popularity Descending',
  sortFirstAirDateAsc: 'First Air Date Ascending',
  sortFirstAirDateDesc: 'First Air Date Descending',
  sortTmdbRatingAsc: 'TMDB Rating Ascending',
  sortTmdbRatingDesc: 'TMDB Rating Descending',
  sortTitleAsc: 'Title (A-Z) Ascending',
  sortTitleDesc: 'Title (Z-A) Descending',
});

const SortOptions: Record<string, TMDBSortOptions> = {
  PopularityAsc: 'popularity.asc',
  PopularityDesc: 'popularity.desc',
  FirstAirDateAsc: 'first_air_date.asc',
  FirstAirDateDesc: 'first_air_date.desc',
  TmdbRatingAsc: 'vote_average.asc',
  TmdbRatingDesc: 'vote_average.desc',
  TitleAsc: 'original_name.asc',
  TitleDesc: 'original_name.desc',
} as const;

const DiscoverTv = () => {
  const intl = useIntl();
  const router = useRouter();
  const [showFilters, setShowFilters] = useState(false);
  const preparedFilters = prepareFilterValues(router.query);
  const updateQueryParams = useUpdateQueryParams({});

  const {
    isLoadingInitialData,
    isEmpty,
    isLoadingMore,
    isReachingEnd,
    titles,
    fetchMore,
    error,
  } = useDiscover<TvResult, never, FilterOptions>('/api/v1/discover/tv', {
    ...preparedFilters,
  });

  if (error) {
    return <ErrorPage statusCode={500} />;
  }

  const title = intl.formatMessage(messages.discovertv);

  return (
    <>
      <PageTitle title={title} />
      <div className="pt-6 md:pt-0">
        <ProductionCountryHeader
          countryCode={preparedFilters.productionCountry}
          mediaType="tv"
        />
        <div className="mb-5 mt-1 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <Header>{title}</Header>
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
            <ProductionCountryMediaToggle
              countryCode={preparedFilters.productionCountry}
              mediaType="tv"
              sortBy={preparedFilters.sortBy}
            />
            <div className="order-2 flex w-full md:order-2 md:w-auto">
              <span className="inline-flex cursor-default items-center rounded-l-md border border-r-0 border-gray-500 bg-gray-800 px-3 text-gray-100 sm:text-sm">
                <BarsArrowDownIcon className="h-6 w-6" />
              </span>
              <select
                id="sortBy"
                name="sortBy"
                className="rounded-r-only"
                value={preparedFilters.sortBy || SortOptions.PopularityDesc}
                onChange={(e) => updateQueryParams('sortBy', e.target.value)}
              >
                <option value={SortOptions.PopularityDesc}>
                  {intl.formatMessage(messages.sortPopularityDesc)}
                </option>
                <option value={SortOptions.PopularityAsc}>
                  {intl.formatMessage(messages.sortPopularityAsc)}
                </option>
                <option value={SortOptions.FirstAirDateDesc}>
                  {intl.formatMessage(messages.sortFirstAirDateDesc)}
                </option>
                <option value={SortOptions.FirstAirDateAsc}>
                  {intl.formatMessage(messages.sortFirstAirDateAsc)}
                </option>
                <option value={SortOptions.TmdbRatingDesc}>
                  {intl.formatMessage(messages.sortTmdbRatingDesc)}
                </option>
                <option value={SortOptions.TmdbRatingAsc}>
                  {intl.formatMessage(messages.sortTmdbRatingAsc)}
                </option>
                <option value={SortOptions.TitleAsc}>
                  {intl.formatMessage(messages.sortTitleAsc)}
                </option>
                <option value={SortOptions.TitleDesc}>
                  {intl.formatMessage(messages.sortTitleDesc)}
                </option>
              </select>
            </div>
            <FilterSlideover
              type="tv"
              currentFilters={preparedFilters}
              onClose={() => setShowFilters(false)}
              show={showFilters}
            />
            <div className="order-3 flex w-full md:order-3 md:w-auto">
              <Button onClick={() => setShowFilters(true)} className="w-full">
                <FunnelIcon />
                <span>
                  {intl.formatMessage(messages.activefilters, {
                    count: countActiveFilters(preparedFilters),
                  })}
                </span>
              </Button>
            </div>
          </div>
        </div>
      </div>
      <ListView
        items={titles}
        isEmpty={isEmpty}
        isReachingEnd={isReachingEnd}
        isLoading={
          isLoadingInitialData || (isLoadingMore && (titles?.length ?? 0) > 0)
        }
        onScrollBottom={fetchMore}
      />
    </>
  );
};

export default DiscoverTv;
