import * as migration_20261104_155651_baseline from './20261104_155651_baseline';
import * as migration_20261104_161615_shop_catalogue from './20261104_161615_shop_catalogue';
import * as migration_20261104_181555_storage_fields from './20261104_181555_storage_fields';
import * as migration_20261104_184009_enrichment_ledger from './20261104_184009_enrichment_ledger';
import * as migration_20261104_195035_shop_orders from './20261104_195035_shop_orders';
import * as migration_20261105_093331_finance_model from './20261105_093331_finance_model';
import * as migration_20261105_102608_finance_pages from './20261105_102608_finance_pages';
import * as migration_20261105_104230_finance_calendar from './20261105_104230_finance_calendar';
import * as migration_20261110_100846_phase5_platform from './20261110_100846_phase5_platform';
import * as migration_20261110_103557_phase5_grain_prices from './20261110_103557_phase5_grain_prices';
import * as migration_20261110_153625_phase6_articles from './20261110_153625_phase6_articles';
import * as migration_20261110_160527_phase7_social from './20261110_160527_phase7_social';
import * as migration_20261110_183406_home_nav from './20261110_183406_home_nav';
import * as migration_20261111_065829_home_slides from './20261111_065829_home_slides';
import * as migration_20261111_155707_shop_foundations from './20261111_155707_shop_foundations';
import * as migration_20261115_095627_market_sources from './20261115_095627_market_sources';
import * as migration_20261115_100616_finance_questions from './20261115_100616_finance_questions';
import * as migration_20261115_113857_news_automation from './20261115_113857_news_automation';
import * as migration_20261115_160912_news_images from './20261115_160912_news_images';
import * as migration_20261126_212358_panel_departments from './20261126_212358_panel_departments';
import * as migration_20261126_220937_panel_org_chart from './20261126_220937_panel_org_chart';
import * as migration_20261202_145601_audit_log from './20261202_145601_audit_log';
import * as migration_20261211_115142_silos_department from './20261211_115142_silos_department';
import * as migration_20261211_121120_crop_quality from './20261211_121120_crop_quality';
import * as migration_20261211_121121_client_data from './20261211_121121_client_data';
import * as migration_20261211_140000_remove_sample_prices from './20261211_140000_remove_sample_prices';
import * as migration_20261222_110845_finance_show_tools from './20261222_110845_finance_show_tools';
import * as migration_20261223_095114_translation_jobs from './20261223_095114_translation_jobs';

export const migrations = [
  {
    up: migration_20261104_155651_baseline.up,
    down: migration_20261104_155651_baseline.down,
    name: '20261104_155651_baseline',
  },
  {
    up: migration_20261104_161615_shop_catalogue.up,
    down: migration_20261104_161615_shop_catalogue.down,
    name: '20261104_161615_shop_catalogue',
  },
  {
    up: migration_20261104_181555_storage_fields.up,
    down: migration_20261104_181555_storage_fields.down,
    name: '20261104_181555_storage_fields',
  },
  {
    up: migration_20261104_184009_enrichment_ledger.up,
    down: migration_20261104_184009_enrichment_ledger.down,
    name: '20261104_184009_enrichment_ledger',
  },
  {
    up: migration_20261104_195035_shop_orders.up,
    down: migration_20261104_195035_shop_orders.down,
    name: '20261104_195035_shop_orders',
  },
  {
    up: migration_20261105_093331_finance_model.up,
    down: migration_20261105_093331_finance_model.down,
    name: '20261105_093331_finance_model',
  },
  {
    up: migration_20261105_102608_finance_pages.up,
    down: migration_20261105_102608_finance_pages.down,
    name: '20261105_102608_finance_pages',
  },
  {
    up: migration_20261105_104230_finance_calendar.up,
    down: migration_20261105_104230_finance_calendar.down,
    name: '20261105_104230_finance_calendar',
  },
  {
    up: migration_20261110_100846_phase5_platform.up,
    down: migration_20261110_100846_phase5_platform.down,
    name: '20261110_100846_phase5_platform',
  },
  {
    up: migration_20261110_103557_phase5_grain_prices.up,
    down: migration_20261110_103557_phase5_grain_prices.down,
    name: '20261110_103557_phase5_grain_prices',
  },
  {
    up: migration_20261110_153625_phase6_articles.up,
    down: migration_20261110_153625_phase6_articles.down,
    name: '20261110_153625_phase6_articles',
  },
  {
    up: migration_20261110_160527_phase7_social.up,
    down: migration_20261110_160527_phase7_social.down,
    name: '20261110_160527_phase7_social',
  },
  {
    up: migration_20261110_183406_home_nav.up,
    down: migration_20261110_183406_home_nav.down,
    name: '20261110_183406_home_nav',
  },
  {
    up: migration_20261111_065829_home_slides.up,
    down: migration_20261111_065829_home_slides.down,
    name: '20261111_065829_home_slides',
  },
  {
    up: migration_20261111_155707_shop_foundations.up,
    down: migration_20261111_155707_shop_foundations.down,
    name: '20261111_155707_shop_foundations',
  },
  {
    up: migration_20261115_095627_market_sources.up,
    down: migration_20261115_095627_market_sources.down,
    name: '20261115_095627_market_sources',
  },
  {
    up: migration_20261115_100616_finance_questions.up,
    down: migration_20261115_100616_finance_questions.down,
    name: '20261115_100616_finance_questions',
  },
  {
    up: migration_20261115_113857_news_automation.up,
    down: migration_20261115_113857_news_automation.down,
    name: '20261115_113857_news_automation',
  },
  {
    up: migration_20261115_160912_news_images.up,
    down: migration_20261115_160912_news_images.down,
    name: '20261115_160912_news_images',
  },
  {
    up: migration_20261126_212358_panel_departments.up,
    down: migration_20261126_212358_panel_departments.down,
    name: '20261126_212358_panel_departments',
  },
  {
    up: migration_20261126_220937_panel_org_chart.up,
    down: migration_20261126_220937_panel_org_chart.down,
    name: '20261126_220937_panel_org_chart',
  },
  {
    up: migration_20261202_145601_audit_log.up,
    down: migration_20261202_145601_audit_log.down,
    name: '20261202_145601_audit_log',
  },
  {
    up: migration_20261211_115142_silos_department.up,
    down: migration_20261211_115142_silos_department.down,
    name: '20261211_115142_silos_department',
  },
  {
    up: migration_20261211_121120_crop_quality.up,
    down: migration_20261211_121120_crop_quality.down,
    name: '20261211_121120_crop_quality',
  },
  {
    up: migration_20261211_121121_client_data.up,
    down: migration_20261211_121121_client_data.down,
    name: '20261211_121121_client_data',
  },
  {
    up: migration_20261211_140000_remove_sample_prices.up,
    down: migration_20261211_140000_remove_sample_prices.down,
    name: '20261211_140000_remove_sample_prices',
  },
  {
    up: migration_20261222_110845_finance_show_tools.up,
    down: migration_20261222_110845_finance_show_tools.down,
    name: '20261222_110845_finance_show_tools',
  },
  {
    up: migration_20261223_095114_translation_jobs.up,
    down: migration_20261223_095114_translation_jobs.down,
    name: '20261223_095114_translation_jobs'
  },
];
