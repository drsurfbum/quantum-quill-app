import { useQuery, useMutation } from '@tanstack/react-query';
import { 
  PlotStructure, 
  PlotStructureTemplate, 
  PlotStructureSection, 
  InsertPlotStructure, 
  InsertPlotStructureSection
} from '@shared/schema';
import { ApiError, currentAccount, queryClient, apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';

// Keep retry identity across reloads and while another tab acknowledges the same request.
const pendingSetups = new Map<string, string>();

export async function createFromTemplate(projectId: number, template: Pick<PlotStructureTemplate, "id">) {
  const list = `/api/projects/${projectId}/plot-structures`;
  const key = `qq:plot-setup:${currentAccount()}:${projectId}:${template.id}`;
  let requestId = pendingSetups.get(key);
  if (!requestId) {
    try {
      requestId = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, requestId);
    } catch {
      throw new Error("Allow site storage so Quantum Quill can retry setup safely.");
    }
    pendingSetups.set(key, requestId);
  }
  const clearRequest = () => {
    if (localStorage.getItem(key) === requestId) localStorage.removeItem(key);
    pendingSetups.delete(key);
  };
  try {
    const response = await apiRequest("POST", list + "/from-template", { templateId: template.id, requestId });
    const structure: PlotStructure = await response.json();
    clearRequest();
    void queryClient.invalidateQueries({ queryKey: [list] });
    return structure;
  } catch (error) {
    if (error instanceof ApiError && error.status < 500 && error.status !== 408) {
      if (error.code === "CREATED_RESULT_MISSING" || error.code === "REQUEST_REUSED" || error.status === 400) clearRequest();
      throw error;
    }
    throw new Error("Couldn’t confirm setup. Retry to finish or open the saved structure without creating a duplicate.");
  }
}

// Get all templates
export function usePlotTemplates() {
  return useQuery<PlotStructureTemplate[]>({
    queryKey: ['/api/plot-templates'],
  });
}

// Get a specific template
export function usePlotTemplate(id: number | null) {
  return useQuery<PlotStructureTemplate>({
    queryKey: [id ? `/api/plot-templates/${id}` : null],
    enabled: !!id
  });
}

// Get plot structures for a project
export function useProjectPlotStructures(projectId: number | string | null) {
  return useQuery<PlotStructure[]>({
    queryKey: [projectId ? `/api/projects/${projectId}/plot-structures` : null],
    enabled: !!projectId
  });
}

// Get a specific plot structure
export function usePlotStructure(id: number | null) {
  return useQuery<PlotStructure>({
    queryKey: [id ? `/api/plot-structures/${id}` : null],
    enabled: !!id
  });
}

// Get sections for a plot structure
export function usePlotStructureSections(structureId: number | null) {
  return useQuery<PlotStructureSection[]>({
    queryKey: [structureId ? `/api/plot-structures/${structureId}/sections` : null],
    enabled: !!structureId
  });
}

// Hook for plot structure actions
export function usePlotStructureActions() {
  const { toast } = useToast();

  // Create a new plot structure
  const createPlotStructureMutation = useMutation({
    mutationFn: async (data: InsertPlotStructure) => {
      const res = await apiRequest('POST', '/api/plot-structures', data);
      return await res.json() as PlotStructure;
    },
    onSettled: (data, error, variables) => {
      if (error) {
        toast({
          title: 'Failed to create plot structure',
          description: error.message,
          variant: 'destructive'
        });
      } else if (data) {
        queryClient.invalidateQueries({ queryKey: [`/api/projects/${variables.projectId}/plot-structures`] });
        toast({
          title: 'Plot structure created',
          description: 'Your new plot structure has been created successfully.'
        });
      }
    }
  });

  // Update plot structure
  const updatePlotStructureMutation = useMutation({
    mutationFn: async ({ id, revision, data }: { id: number, revision: number, data: Partial<PlotStructure> }) => {
      const res = await apiRequest('PUT', `/api/plot-structures/${id}`, { ...data, _revision: revision });
      return await res.json() as PlotStructure;
    },
    onSettled: (data, error, variables) => {
      if (error) {
        toast({
          title: 'Failed to update plot structure',
          description: error.message,
          variant: 'destructive'
        });
      } else if (data) {
        queryClient.invalidateQueries({ queryKey: [`/api/plot-structures/${variables.id}`] });
        queryClient.invalidateQueries({ queryKey: [`/api/projects/${data.projectId}/plot-structures`] });
        toast({
          title: 'Plot structure updated',
          description: 'Your plot structure has been updated successfully.'
        });
      }
    }
  });

  // Delete plot structure
  const deletePlotStructureMutation = useMutation({
    mutationFn: async (id: number) => {
      const structure = await queryClient.getQueryData<PlotStructure>([`/api/plot-structures/${id}`]);
      await apiRequest('DELETE', `/api/plot-structures/${id}`);
      return structure;
    },
    onSettled: (data, error) => {
      if (error) {
        toast({
          title: 'Failed to delete plot structure',
          description: error.message,
          variant: 'destructive'
        });
      } else {
        if (data) {
          queryClient.invalidateQueries({ queryKey: [`/api/projects/${data.projectId}/plot-structures`] });
          queryClient.removeQueries({ queryKey: [`/api/plot-structures/${data.id}`] });
        }
        toast({
          title: 'Plot structure deleted',
          description: 'Your plot structure has been deleted successfully.'
        });
      }
    }
  });

  // Create section
  const createSectionMutation = useMutation({
    mutationFn: async (data: InsertPlotStructureSection) => {
      const res = await apiRequest('POST', '/api/plot-structure-sections', data);
      return await res.json() as PlotStructureSection;
    },
    onSettled: (data, error) => {
      if (error) {
        toast({
          title: 'Failed to create section',
          description: error.message,
          variant: 'destructive'
        });
      } else if (data) {
        queryClient.invalidateQueries({ queryKey: [`/api/plot-structures/${data.plotStructureId}/sections`] });
        toast({
          title: 'Section created',
          description: 'Your new section has been created successfully.'
        });
      }
    }
  });

  // Update section
  const updateSectionMutation = useMutation({
    mutationFn: async ({ id, revision, data }: { id: number, revision: number, data: Partial<PlotStructureSection> }) => {
      const res = await apiRequest('PUT', `/api/plot-structure-sections/${id}`, { ...data, _revision: revision });
      const result = await res.json() as PlotStructureSection;
      
      // Silent cache update after successful save
      queryClient.setQueryData(
        [`/api/plot-structures/${result.plotStructureId}/sections`], 
        (oldData: PlotStructureSection[] | undefined) => {
          if (!oldData) return [result];
          return oldData.map(section => 
            section.id === result.id ? { ...section, ...result } : section
          );
        }
      );
      
      queryClient.setQueryData(
        [`/api/plot-structure-sections/${result.id}`], 
        result
      );
      
      return result;
    }
  });

  // Delete section
  const deleteSectionMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest('DELETE', `/api/plot-structure-sections/${id}`);
    },
    onSettled: (data, error) => {
      if (error) {
        toast({
          title: 'Failed to delete section',
          description: error.message,
          variant: 'destructive'
        });
      } else {
        toast({
          title: 'Section deleted',
          description: 'Your section has been deleted successfully.'
        });
      }
    }
  });

  return {
    createPlotStructure: createPlotStructureMutation.mutate,
    updatePlotStructure: updatePlotStructureMutation.mutate,
    deletePlotStructure: deletePlotStructureMutation.mutateAsync,
    createSection: createSectionMutation.mutate,
    updateSection: updateSectionMutation.mutate,
    deleteSection: deleteSectionMutation.mutate,
    createFromTemplate,
    // Provide loading states
    isLoading: 
      createPlotStructureMutation.isPending || 
      updatePlotStructureMutation.isPending || 
      deletePlotStructureMutation.isPending ||
      createSectionMutation.isPending ||
      updateSectionMutation.isPending ||
      deleteSectionMutation.isPending
  };
}