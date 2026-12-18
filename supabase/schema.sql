-- =============================================================================
-- ÁNGELES ACHILLES — ESQUEMA COMPLETO CAMPUS + CATÁLOGO + PAGOS (SUPABASE)
-- Cumple Supabase Postgres Best Practices & Security Checklist:
-- - RLS activado en todas las tablas expuestas en public
-- - Uso de TO authenticated / TO anon + (select auth.uid()) (sin auth.role())
-- - Autorización por tabla profiles.role protegida (sin user_metadata)
-- - Índices en todas las Foreign Keys
-- - Buckets de Storage privados (solo URLs firmadas desde el servidor)
-- =============================================================================

-- 1. PROFILES (vinculado a auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text default '',
  role text not null default 'student' check (role in ('student', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Helper seguro en esquema privado para verificar rol admin sin recursión RLS
create schema if not exists private;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
  );
$$;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated;

-- Trigger para crear perfil automáticamente al registrarse un usuario
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure private.handle_new_user();

create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or private.is_admin());

create policy "profiles_update_own_non_role"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check (
    (select auth.uid()) = id
    and role = (select p.role from public.profiles p where p.id = (select auth.uid()))
  );

create policy "profiles_admin_all"
  on public.profiles for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 2. PRODUCTS (Cursos, Asesorías, E-books con precios ARS y USD)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  legacy_woo_id integer unique,
  title text not null,
  short_description text default '',
  category text not null check (category in ('curso', 'ebook', 'asesoria')),
  price_ars integer not null check (price_ars >= 0),
  regular_price_ars integer check (regular_price_ars is null or regular_price_ars >= 0),
  price_usd numeric(10, 2) not null check (price_usd >= 0),
  image_url text default '',
  landing_url text default '',
  ebook_storage_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products enable row level security;

create policy "products_public_read_active"
  on public.products for select
  to anon, authenticated
  using (is_active = true or private.is_admin());

create policy "products_admin_write"
  on public.products for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 3. COURSES
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products (id) on delete set null,
  slug text not null unique,
  title text not null,
  description text default '',
  thumbnail_url text default '',
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_courses_product_id on public.courses (product_id);
alter table public.courses enable row level security;

create policy "courses_public_read_published"
  on public.courses for select
  to anon, authenticated
  using (is_published = true or private.is_admin());

create policy "courses_admin_write"
  on public.courses for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 4. MODULES (Temas dentro de cada curso)
create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  title text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_modules_course_id on public.modules (course_id, sort_order);
alter table public.modules enable row level security;

-- 5. LESSONS (Clases con YouTube y/o PDF protegido en Storage privado)
create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  module_id uuid not null references public.modules (id) on delete cascade,
  title text not null,
  description text default '',
  youtube_url text,
  pdf_storage_path text,
  duration_minutes integer default 0,
  is_free_preview boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_lessons_course_id on public.lessons (course_id, sort_order);
create index if not exists idx_lessons_module_id on public.lessons (module_id, sort_order);
alter table public.lessons enable row level security;

-- 6. ENROLLMENTS (Matrículas activas de alumnos en cursos)
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  source text not null default 'manual' check (source in ('manual', 'mercadopago', 'paypal', 'migration')),
  enrolled_at timestamptz not null default now(),
  unique (user_id, course_id)
);

create index if not exists idx_enrollments_user_id on public.enrollments (user_id);
create index if not exists idx_enrollments_course_id on public.enrollments (course_id);
alter table public.enrollments enable row level security;

create policy "enrollments_select_own_or_admin"
  on public.enrollments for select
  to authenticated
  using ((select auth.uid()) = user_id or private.is_admin());

create policy "enrollments_admin_write"
  on public.enrollments for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Políticas de modules y lessons: solo alumnos matriculados, preview gratuito o admin
create policy "modules_select_enrolled_or_admin"
  on public.modules for select
  to authenticated
  using (
    private.is_admin()
    or exists (
      select 1 from public.enrollments e
      where e.course_id = modules.course_id
        and e.user_id = (select auth.uid())
        and e.status = 'active'
    )
  );

create policy "modules_admin_write"
  on public.modules for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

create policy "lessons_select_enrolled_preview_or_admin"
  on public.lessons for select
  to authenticated
  using (
    is_free_preview = true
    or private.is_admin()
    or exists (
      select 1 from public.enrollments e
      where e.course_id = lessons.course_id
        and e.user_id = (select auth.uid())
        and e.status = 'active'
    )
  );

create policy "lessons_admin_write"
  on public.lessons for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 7. LESSON PROGRESS (Progreso de clases por alumno)
create table if not exists public.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  completed boolean not null default true,
  completed_at timestamptz not null default now(),
  unique (user_id, lesson_id)
);

create index if not exists idx_lesson_progress_user_id on public.lesson_progress (user_id);
create index if not exists idx_lesson_progress_lesson_id on public.lesson_progress (lesson_id);
alter table public.lesson_progress enable row level security;

create policy "lesson_progress_own_select"
  on public.lesson_progress for select
  to authenticated
  using ((select auth.uid()) = user_id or private.is_admin());

create policy "lesson_progress_own_insert"
  on public.lesson_progress for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "lesson_progress_own_update"
  on public.lesson_progress for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "lesson_progress_own_delete"
  on public.lesson_progress for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 8. ORDERS (Órdenes de Mercado Pago y PayPal — Fase 3)
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  product_id uuid not null references public.products (id) on delete restrict,
  customer_email text not null,
  customer_name text default '',
  provider text not null check (provider in ('mercadopago', 'paypal', 'manual')),
  provider_payment_id text unique,
  currency text not null check (currency in ('ARS', 'USD')),
  amount numeric(12, 2) not null check (amount >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_user_id on public.orders (user_id);
create index if not exists idx_orders_product_id on public.orders (product_id);
create index if not exists idx_orders_email on public.orders (customer_email);
alter table public.orders enable row level security;

create policy "orders_select_own_or_admin"
  on public.orders for select
  to authenticated
  using ((select auth.uid()) = user_id or private.is_admin());

create policy "orders_admin_write"
  on public.orders for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- 9. STORAGE BUCKETS PRIVADOS (PDFs de cursos y E-books)
insert into storage.buckets (id, name, public)
values
  ('course-materials', 'course-materials', false),
  ('ebooks-files', 'ebooks-files', false)
on conflict (id) do nothing;

-- =============================================================================
-- DATOS SEMILLA: CATÁLOGO REAL (10 PRODUCTOS) Y 3 CURSOS ACTUALES
-- =============================================================================
insert into public.products (slug, legacy_woo_id, title, short_description, category, price_ars, regular_price_ars, price_usd, image_url, landing_url)
values
  ('curso-asincronico-tu-casa-tu-aliada', 1242, 'Curso de iniciación: Tu Casa, tu aliada (Asincrónico)', 'Recorrido asincrónico de 19 lecciones para aplicar el Feng Shui esencial paso a paso a tu ritmo.', 'curso', 290000, null, 290, 'https://angelesachilles.com.ar/wp-content/uploads/2025/11/Bievenida-al-curso-tu-casa-tu-aliada-asincronico-1.webp', '/programa-tu-casa-tu-aliada/'),
  ('curso-tu-casa-tu-aliada-edicion-2-sincronico', 1844, 'Curso Tu Casa Tu Aliada. Feng Shui Edición 2. Sincrónico', 'Edición con acompañamiento en vivo para transformar la energía de tu hogar junto a Ángeles.', 'curso', 290000, null, 290, 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/Tu-casa-tu-aliada.webp', '/tu-casa-tu-aliada/'),
  ('curso-radiestesia', 1847, 'Curso Radiestesia', 'Aprende a utilizar el péndulo y las varillas para detectar y armonizar las energías sutiles de tu hogar.', 'curso', 120000, null, 120, 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/Radiestesia-curso-.webp', '/radiestesia/'),
  ('quiero-mi-terapia-para-mi-casa', 1652, 'Quiero mi Terapia para mi Casa', 'Sesión terapéutica para liberar bloqueos energéticos y reconectar con la armonía de tu espacio.', 'asesoria', 160000, null, 160, 'https://angelesachilles.com.ar/wp-content/uploads/2026/09/terapia-para-tu-casa-frame-1.webp', '/terapia-para-tu-casa/'),
  ('asesoria-personalizada', 1373, 'Asesoría Personalizada: Hablemos de Tu Hogar', 'Reunión 1:1 de 2 horas para analizar el mapa Bagua y potenciar el equilibrio de tu hogar.', 'asesoria', 130000, null, 130, 'https://angelesachilles.com.ar/wp-content/uploads/2024/08/Angeles-Achilles-Espacios-Feng-Shui-Asesoria.jpg', '/asesoria-personalizada/'),
  ('e-book-coleccion-completa', 1651, 'E-book Colección completa', 'Los 4 e-books de plantas y energía del hogar reunidos con precio promocional.', 'ebook', 24900, 31600, 25, 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/e-book-sin-fondo.png', '/ebooks-plantas/'),
  ('e-book-plantas-que-vibran-con-tu-espacio', 1643, 'E-book Plantas que vibran con tu espacio', 'Descubrí qué plantas elegir para cada ambiente según su vibración y el mapa Bagua.', 'ebook', 8900, null, 9, 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-1.jpg', '/ebooks-plantas/'),
  ('e-book-cuidado-inteligente-de-las-plantas', 1644, 'E-book Cuidado inteligente de las plantas', 'Guía práctica de luz, riego y vitalidad para mantener tus plantas sanas y radiantes.', 'ebook', 7900, null, 8, 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-2.jpg', '/ebooks-plantas/'),
  ('e-book-plantas-que-se-potencian', 1649, 'E-book Plantas que se potencian', 'Combinaciones armoniosas de plantas para multiplicar el bienestar en tu casa.', 'ebook', 7900, null, 8, 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-3.jpg', '/ebooks-plantas/'),
  ('e-book-rituales-de-activacion-de-las-plantas', 1650, 'E-book Rituales de activación de las plantas', 'Rituales conscientes para activar la energía de prosperidad y calma con tus plantas.', 'ebook', 6900, null, 7, 'https://angelesachilles.com.ar/wp-content/uploads/2026/08/portada-ebook-4.jpg', '/ebooks-plantas/')
on conflict (slug) do nothing;

insert into public.courses (product_id, slug, title, description, thumbnail_url)
select p.id, p.slug, p.title, p.short_description, p.image_url
from public.products p
where p.category = 'curso'
on conflict (slug) do nothing;


-- 10. CONTACTS (Mini CRM + sincronización Mailrelay)
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null default '',
  phone text not null default '',
  source text not null default 'manual',
  status text not null default 'lead' check (status in ('lead', 'interesado', 'cliente', 'inactivo')),
  tags text[] not null default '{}'::text[],
  notes text not null default '',
  mailrelay_synced boolean not null default false,
  mailrelay_synced_at timestamptz,
  mailrelay_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_contacts_status on public.contacts (status);
create index if not exists idx_contacts_source on public.contacts (source);
create index if not exists idx_contacts_mailrelay_synced on public.contacts (mailrelay_synced);
create index if not exists idx_contacts_created_at on public.contacts (created_at desc);

alter table public.contacts enable row level security;

create policy "contacts_admin_all"
  on public.contacts for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());
