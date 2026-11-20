import { randomUUID } from 'node:crypto';
import { ProjectForm } from '@/components/projects/project-form';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { projectRoles } from '@/server/services/projects';
import { newProject } from '../actions';

export default async function NewProjectPage() {
  await requireOwner();
  const roles = await projectRoles();
  return (
    <>
      <h1 className="text-heading font-semibold">新建准备项目</h1>
      <Card className="w-full max-w-3xl">
        <ProjectForm roles={roles} action={newProject.bind(null, randomUUID())} />
      </Card>
    </>
  );
}
