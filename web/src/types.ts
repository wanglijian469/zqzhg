import type {ReferencePrice} from './reference-price';

export type Lang = 'zh' | 'en';
export interface Hall {hero_media_id?:number;version?:number;id:number;slug:string;name:string;name_en:string;icon:string;status:'open'|'preparing';theme:string;description?:string;description_en?:string}
export interface MerchantAuthResponse {token:string;account:{id:number;login_name?:string;role:string}}
export interface MerchantDashboard {products:{total:number;public:number;draft:number;pending:number;rejected:number}}
export interface CompanyContact {area?:string;area_en?:string;name?:string;name_en?:string;phone?:string;wechat?:string}
export interface GalleryAnnotation {media_id:number;title?:string;title_en?:string;description?:string;description_en?:string}
export interface CompanyCredential extends GalleryAnnotation {kind:"qualification"|"award"}
export interface CompanyProfile {supply_product_category_ids?:number[];supply_region_codes?:string[];credentials?:CompanyCredential[];gallery_annotations?:GalleryAnnotation[];short_name?:string;short_name_en?:string;summary?:string;summary_en?:string;logo_media_id?:number;cover_media_id?:number;established?:string;staff?:string;factory_area?:string;equipment?:string;equipment_en?:string;capacity?:string;capacity_en?:string;website?:string;contact_name?:string;contact_name_en?:string;contacts?:CompanyContact[]}
export interface ShowroomDisplay {vendor_id:number;mode:"auto"|"manual";product_ids:number[];version:number;limit:number;selected:{product_id:number;public_visible:boolean;item?:Item}[];preview_products:Item[]}
export interface ShowroomResponse {vendor_product_categories?:VendorProductCategory[];business_category?:{id:number;name:string;name_en?:string}|null;representative_products?:Item[];home_products?:Item[];resource_counts?:{video:number;catalog:number};item:Item;categories?:Taxonomy["categories"];product_count?:number;product_3d_count?:number;canonical_url:string;products?:Page}
export interface AIParameter {parameter_name:string;raw_value:string;raw_unit:string;normalized_value:string|null;normalized_unit:string|null;source_page:number;review_required:boolean}
export interface AIProductModel {model_name:string;variant?:string;parameters:AIParameter[]}
export interface ProductDetails {series_name:string;features:string[];applications:string[];models:AIProductModel[];images:{media_id:number;image_type:string;source_page:number;caption?:string}[];source_pages:number[]}
export interface Product3DDisplay {model_id:number;cover_id?:number}
export interface Data {display_3d?:Product3DDisplay|null;reference_price?:ReferencePrice|null;product_details?:ProductDetails;vendor_product_category_id?:number;primary_category_id?:number;secondary_category_ids?:number[];business_nature?:string;product_category_id?:number;brand?:string;model?:string;applicable_brands?:string[];applicable_models?:string[];industrial_belt_ids?:number[];region_code?:string;company_profile?:CompanyProfile;name: string; name_en: string; main_products: string; keywords: string; region_id: number; region_name: string; category_id: number; description: string; description_en: string; phone: string; wechat: string; address: string; parameters: string; media_ids: number[] | null}
export interface VendorSummary {showroom_slug?:string;id:number; name:string; name_en:string; region_id:number; region_name:string}
export interface Item {vendor_product_category?:VendorProductCategory;demonstration?:boolean;taxonomy_required?:boolean;hall_id?:number;showroom_slug?:string;id: number; kind: 'vendor' | 'product'; vendor_id: number; owner_id: number; data: Data; status: string; revision_id: number; review_note: string; visible: boolean; public_visible: boolean; featured: boolean; sort_order: number; matching_products?: Item[]; vendor?:VendorSummary; published?:Item; product_count?:number; updated_at?:string}
export interface AdminAccount {role?:string;phone?:string|null;phone_verified?:boolean;id:number;username:string;login_name:string|null;vendor_id:number;vendor_name:string;product_count:number;password_login:boolean;phone_login:boolean;created_at:string}
export interface PasswordResetResult {account_id:number;login_name:string;password:string;revoked_sessions:number}
export interface Operation {id:number;actor_id:number;actor_name?:string;target_kind:string;target_id:number;action:string;note:string;created_at:string}
export interface AdminDashboard {counts:Record<string,number>;recent_operations:Operation[];account:{id:number;username:string;role?:string;permissions?:string[]}}
export interface AdminSystem {public_protection?:{enabled:boolean;active_ip_count:number;interceptions:Record<string,number>};service:string;environment:string;database_ok:boolean;media_ok:boolean;media_files:number;media_bytes:number;sms_provider:string;aliyun_configured:boolean;checked_at:string;product_limit:number}
export interface Collection<T> {items:T[];total:number;page:number;page_size:number}
export interface IndustrialBelt {id:number;hall_id:number;name:string;name_en:string;sort_order:number;enabled:boolean}
export interface Taxonomy {industrial_belts?:IndustrialBelt[];aliases?:{source_id:number;target_id:number}[];halls: Hall[]; categories: {id: number;selectable?:boolean;category_kind?:'legacy'|'vendor'|'product';code?:string;image_media_id?:number;search_aliases?:string;deleted_at?:string;suggestion_status?:string;owner_id?:number;reference_count?:number;vendor_name?:string; product_count?:number;parent_id: number; hall_id: number; name: string; name_en: string; enabled: boolean; sort_order: number}[]; regions: {administrative_code?:string;id: number; name: string; name_en: string; enabled: boolean}[]}
export interface Page {items: Item[]; total: number; page: number; page_size: number}
export const emptyData: Data = {name:'', name_en:'', main_products:'', keywords:'', region_id:0, region_name:'', category_id:0, description:'', description_en:'', phone:'', wechat:'', address:'', parameters:'', media_ids:[]};

export interface HomeDisplayConfig {hero_media_id:number;version:number;vendor_limit:number;selected_vendor_count:number;updated_at?:string}
export interface HomeResponse {hall?:Hall;hero?:{media_id:number};vendors:Item[];products:Item[];vendor_count:number}

export interface VendorProductCategory {id:number;vendor_id:number;hall_id:number;industry_category_id:number;name:string;name_en:string;sort_order:number;enabled:boolean;industry_name?:string;industry_name_en?:string;product_count?:number;needs_industry?:boolean}
export interface VendorProductCategoryList {items:VendorProductCategory[];industry_categories:Taxonomy['categories'];preferred_industry_ids:number[];vendor_id:number}
