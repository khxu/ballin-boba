import type { ReviewPhoto } from "../lib/photos.ts";

/**
 * Zero-JS swipeable gallery for 1–4 review photos using CSS scroll-snap.
 */
export function PhotoCarousel(
  {
    photos,
    idPrefix,
    altPrefix,
  }: {
    photos: ReviewPhoto[];
    idPrefix: string;
    altPrefix: string;
  },
) {
  if (photos.length === 0) return null;

  const total = photos.length;

  return (
    <div class="relative overflow-hidden">
      <div
        class="photo-carousel aspect-[4/3] rounded-lg border border-neutral-200 bg-neutral-100"
        role="region"
        aria-label={`${altPrefix} photos (${total})`}
      >
        {photos.map((photo, index) => {
          const slideId = `${idPrefix}-photo-${index + 1}`;
          const prevId = `${idPrefix}-photo-${index === 0 ? total : index}`;
          const nextId = `${idPrefix}-photo-${index + 1 === total ? 1 : index + 2}`;
          return (
            <figure key={photo.id} id={slideId} class="photo-slide relative h-full w-full">
              <img
                src={photo.url}
                alt={`${altPrefix} — photo ${index + 1} of ${total}`}
                loading="lazy"
                class="h-full w-full object-cover"
              />
              {total > 1 && (
                <>
                  <span class="pointer-events-none absolute right-3 top-3 rounded-full bg-neutral-900/75 px-2.5 py-0.5 text-xs font-medium text-white">
                    {index + 1} / {total}
                  </span>
                  <a
                    href={`#${prevId}`}
                    aria-label={`Previous photo (${index === 0 ? total : index} of ${total})`}
                    class="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 px-2.5 py-1 text-sm font-semibold text-neutral-900 shadow hover:bg-white"
                  >
                    ‹
                  </a>
                  <a
                    href={`#${nextId}`}
                    aria-label={`Next photo (${index + 1 === total ? 1 : index + 2} of ${total})`}
                    class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 px-2.5 py-1 text-sm font-semibold text-neutral-900 shadow hover:bg-white"
                  >
                    ›
                  </a>
                </>
              )}
            </figure>
          );
        })}
      </div>

      {total > 1 && (
        <div class="mt-2 flex items-center justify-center gap-1.5" aria-label="Choose photo">
          {photos.map((photo, index) => (
            <a
              key={photo.id}
              href={`#${idPrefix}-photo-${index + 1}`}
              aria-label={`Jump to photo ${index + 1}`}
              class="inline-block h-2 w-2 rounded-full bg-neutral-300 hover:bg-neutral-700"
            />
          ))}
        </div>
      )}
    </div>
  );
}
