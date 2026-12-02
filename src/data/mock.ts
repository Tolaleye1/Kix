import {productPhotos,categoryPhotos} from './unsplash';
import type { ProductSummary, Category } from '../wix/storefront/types';
// Preview fixtures only; replace consumers with Wix catalog results when connected.
export const products: ProductSummary[] = [['rise-01','Kix Stride 1 Retro','$229'],['motion-high','Kix Court One High','$89'],['pulse-high','Kix Court Strap High','$279'],['transit','Kix Transit','$349'],['court-mid','Kix Court Mid','$229'],['form-02','Kix Form 02','$309'],['shift','Kix Shift','$95']].map(([slug,name,price]) => ({id:`example-${slug}`,slug,name,price,maxPrice:price,fromPrice:false,compareAtPrice:null,discountNames:[],pricePerUnit:null,ribbon:null,ribbons:[],minPriceVariantId:null,availability:'OUT_OF_STOCK',preorder:false,hasSubscriptions:false,imageUrl:productPhotos[slug].url,hoverImageUrl:'',optionsSummary:'',swatches:[],quickAddable:false}));
export const categories: Category[] = ['Lifestyle','Running','Basketball','Skate','Training'].map((name,index) => ({id:`example-${name.toLowerCase()}`,slug:name.toLowerCase(),name,description:'',imageUrl:categoryPhotos[name.toLowerCase()].url,parentId:null,index,productCount:null,breadcrumbs:[]}));
export const categoryTones = ['beige','mint','peach','pink','lilac'] as const;
export const arrivalTones = ['beige','mint','pink'] as const;
export const popularTones = ['mint','peach','lilac','purple'] as const;
export const heroSlides = [
 {eyebrow:'New release',title:['KIX STRIDE 1 RETRO'],copy:'Timeless style. Reimagined for today.',asset:'Kix Stride 1 Retro',photo:productPhotos['rise-01']},
 {eyebrow:'Find your rhythm',title:['KIX MOTION','MAKE MOVES'],copy:'A fresh perspective. Every day.',asset:'Kix Court One High',photo:productPhotos['motion-high']},
 {eyebrow:'Set the pace',title:['KIX PULSE','KEEP MOVING'],copy:'Your style. Your next step.',asset:'Kix Court Strap High',photo:productPhotos['pulse-high']},
 {eyebrow:'Take a new route',title:['KIX TRANSIT','GO YOUR WAY'],copy:'Make the everyday your own.',asset:'Kix Transit',photo:productPhotos['transit']},
];
export const collectionSlides = [
 {eyebrow:'Collection preview',title:['BUILT FOR','WHAT’S NEXT'],copy:'Icons, reimagined.',asset:'Kix Transit',photo:productPhotos['transit']},
 {eyebrow:'Collection preview',title:['A NEW','PERSPECTIVE'],copy:'Find your next move.',asset:'Kix Court Mid',photo:productPhotos['court-mid']},
 {eyebrow:'Collection preview',title:['FIND YOUR','OWN FORM'],copy:'Style in motion.',asset:'Kix Form 02',photo:productPhotos['form-02']},
 {eyebrow:'Collection preview',title:['MAKE','THE SHIFT'],copy:'Go your own way.',asset:'Kix Shift',photo:productPhotos['shift']},
];
