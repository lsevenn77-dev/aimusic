-- Retire only the reviewed pre-video scripts and their three public editions.
-- The :original-retired marker removes a script from discovery and room selection
-- without invalidating its participants' existing projects. Keep all recording,
-- video, credit, report and payment records intact.
WITH reviewed(id, owner_id, root_id, state, created, updated, revision) AS (VALUES
 ('c29c7620-8218-4fef-aedd-90a854713d65', '73f48adc-663c-4700-b96c-c149c4ef9e12', NULL, 'recording', 1795011563, 1795195213, 3),
 ('0e1e30e6-4b61-4f0d-816e-5cc88e3493cb', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recording', 1795008966, 1795190895, 3),
 ('b708d687-3f7a-4def-a1e6-9c29d5505c6d', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recording', 1795007527, 1795184440, 3),
 ('bbced3a2-937a-426b-81f4-7251a6b1e398', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recording', 1795007374, 1795785165, 3),
 ('7ed7ab9e-bbc7-427a-a443-f14e02f2cea8', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recording', 1794841507, 1794930194, 3),
 ('badf2c19-218b-4ab9-98a5-158e324b5c1b', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recording', 1794841393, 1795784719, 3),
 ('a983891f-71e5-4acb-b322-3295fc1bcd15', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recruiting', 1794643669, 1794847536, 3),
 ('42c563b1-a7b2-43e8-bb31-99a593d7bb55', 'de9247b5-de49-458b-b048-da61f9b5f75b', NULL, 'recruiting', 1794633381, 1794633385, 2),
 ('50522811-5ad0-44aa-86a4-d608377400a3', 'de9247b5-de49-458b-b048-da61f9b5f75b', '7ed7ab9e-bbc7-427a-a443-f14e02f2cea8', 'complete', 1794841507, 1794842426, 2),
 ('0920d03e-495a-45ec-9c32-89829f21ba3c', 'de9247b5-de49-458b-b048-da61f9b5f75b', 'badf2c19-218b-4ab9-98a5-158e324b5c1b', 'complete', 1794841393, 1794842411, 2),
 ('b8026289-65b5-49c3-98d1-18c730a5bcd1', 'de9247b5-de49-458b-b048-da61f9b5f75b', 'a983891f-71e5-4acb-b322-3295fc1bcd15', 'complete', 1794644586, 1794645080, 2)
)
INSERT INTO admin_audit (id, admin_id, action, target, created)
SELECT CASE WHEN p.root_id IS NULL THEN p.id || ':original-retired' ELSE 'text-final-0139:' || p.id END,
 'migration:text-dubbing-0139',
 CASE WHEN p.root_id IS NULL THEN 'dubbing-catalog-retire-original' ELSE 'dubbing-catalog-retire-final' END,
 json_object('projectId',p.id,'ownerId',p.owner_id,'rootId',p.root_id,'title',p.title,
  'visibility',p.visibility,'state',p.state,'revision',p.revision,'updated',p.updated,'deletedAt',p.deleted_at),
 unixepoch()
FROM reviewed r JOIN dubbing_projects p ON p.id=r.id AND p.owner_id=r.owner_id AND p.root_id IS r.root_id
WHERE p.created=r.created AND p.updated=r.updated AND p.revision=r.revision AND p.state=r.state
 AND p.deleted_at=0 AND p.visibility='public'
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
-- Use the normal reversible deletion flags only on the reviewed finished editions.
UPDATE dubbing_projects AS p
SET deleted_at=a.created, visibility='private', revision=p.revision+1, updated=a.created
FROM admin_audit a
WHERE a.id='text-final-0139:' || p.id AND a.admin_id='migration:text-dubbing-0139'
 AND a.action='dubbing-catalog-retire-final' AND p.state='complete' AND p.visibility='public' AND p.deleted_at=0
 AND p.id=json_extract(a.target,'$.projectId') AND p.owner_id=json_extract(a.target,'$.ownerId')
 AND p.root_id=json_extract(a.target,'$.rootId') AND p.revision=json_extract(a.target,'$.revision')
 AND p.updated=json_extract(a.target,'$.updated');
