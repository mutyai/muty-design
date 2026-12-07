export function createMembershipService({user,request,url,login,features=()=>null}){
  let membershipRequest,membershipOwner,membershipValue;
  const service={
    url,
    get billingEnabled(){return features()?.stripeBilling!==false;},
    priceLabel:plan=>features()?.billingPriceLabels?.[plan],
    get hostedAIEnabled(){return features()?.hostedAI!==false;},
    current:()=>membershipOwner===user()?.id?membershipValue:null,
    summary({session}={}){
      const id=user()?.id;
      if(!id)return Promise.resolve(null);
      if(id!==membershipOwner){membershipOwner=id;membershipRequest=null;membershipValue=null;}
      if(session||!membershipRequest){
        const confirm=session&&service.billingEnabled;
        const pendingRequest=request(confirm?'billing_confirm':'membership',confirm?{session}:undefined);
        membershipRequest=pendingRequest.then(value=>{
          if(membershipRequest===pending&&user()?.id===id){
            membershipValue=value;
            window.dispatchEvent(new Event('muty-membership-change'));
          }
          return user()?.id===id?value:null;
        }).catch(error=>{if(membershipRequest===pending)membershipRequest=null;throw error;});
        const pending=membershipRequest;
      }
      return membershipRequest;
    },
    signedIn:()=>!!user(),
    accountId:()=>user()?.id,
    login:()=>login(),
    invalidate(){membershipRequest=null;},
    request:async(action,payload,signal)=>{
      try{return await request(action,payload,signal);}
      finally{if(action==='platform_generate'||action==='upload')membershipRequest=null;}
    }
  };
  return service;
}
