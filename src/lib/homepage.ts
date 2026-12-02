import {fetchCategories, fetchProductsByCategory} from '../wix/storefront/catalog';
import type {Category, ProductSummary} from '../wix/storefront/types';
import {categoryOrder, collectionEditorial, heroEditorial, homeCategories} from '../data/home';

export interface HomeSlide { eyebrow: string; title: string[]; copy: string; product: ProductSummary; }
export interface HomeCollection { products: ProductSummary[]; state: 'ready' | 'error'; }
type Readers = { categories: typeof fetchCategories; products: typeof fetchProductsByCategory };

/** Compose existing kit DTOs. Failures never substitute merchandise from another collection. */
export async function loadHomepage(read: Readers = {categories: fetchCategories, products: fetchProductsByCategory}) {
  // The kit returns [] on a category transport failure; treat it conservatively.
  const categories = await read.categories().catch(() => [] as Category[]);
  const available = new Set(categories.map(category => category.id));
  const requests = [
    [homeCategories.arrivals, 3], [homeCategories.popular, 4], [homeCategories.sports, 24],
  ] as const;
  const results = await Promise.allSettled(requests.map(([id, limit]) =>
    available.has(id) ? read.products(id, {limit}) : Promise.reject(new Error('Collection unavailable')),
  ));
  const collection = (index: number): HomeCollection => {
    const result = results[index];
    return result.status === 'fulfilled' ? {products: result.value, state: 'ready'} : {products: [], state: 'error'};
  };
  const sports = collection(2);
  const bySlug = new Map(sports.products.map(product => [product.slug, product]));
  const slides = (editorial: Array<{slug: string; eyebrow: string; copy: string; title?: string[]}>): HomeSlide[] =>
    editorial.flatMap(item => {
      const product = bySlug.get(item.slug);
      return product ? [{eyebrow: item.eyebrow, title: item.title ?? [product.name], copy: item.copy, product}] : [];
    });
  const tiles = categoryOrder.flatMap(slug => {
    const category = categories.find(item => item.slug === slug && item.parentId === homeCategories.sports);
    return category ? [category] : [];
  });
  return {
    categories: tiles, categoriesUnavailable: tiles.length !== categoryOrder.length,
    arrivals: collection(0), popular: collection(1),
    hero: slides(heroEditorial), collection: slides(collectionEditorial),
  };
}
